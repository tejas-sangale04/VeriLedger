import re
from functools import lru_cache
from io import BytesIO
from threading import Lock

import cv2
import numpy as np
import pypdfium2 as pdfium
from docling_parse.pdf_parser import DoclingPdfParser
from PIL import Image, ImageOps
from rapidocr import RapidOCR

from app.agents.local import LocalReadError

# PDFium is not thread-safe. Bound concurrent OCR memory use in the same worker.
_reader_lock = Lock()


@lru_cache(maxsize=1)
def engine():
    return RapidOCR()


class OCRCells(list):
    """Retain per-box recognition evidence alongside the mapper's coordinate triples."""

    def __init__(self, cells, scores):
        super().__init__(cells)
        self.scores = {cell: float(score) for cell, score in zip(cells, scores, strict=True)}


def upright(image):
    """Use asymmetric whitespace as a prior, verified later by OCR geometry."""

    gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
    y, x = np.where(gray < 145)
    if not len(y):
        return image
    h, w = gray.shape
    margins = [h - y.max(), x.min(), y.min(), w - x.max()]
    order = np.argsort(margins)
    if margins[order[-1]] > max(0.07 * min(h, w), 1.45 * margins[order[-2]]):
        return np.ascontiguousarray(np.rot90(image, int(order[-1])))
    return image


def enhance(im):
    """Maximize horizontal text projection after coarse orientation."""

    gray = cv2.cvtColor(im, cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    small = cv2.resize(gray, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    mask = (small < 185).astype(np.uint8)

    def score(a):
        sh, sw = mask.shape
        mat = cv2.getRotationMatrix2D((sw / 2, sh / 2), float(a), 1)
        proj = cv2.warpAffine(mask, mat, (sw, sh), flags=cv2.INTER_NEAREST).sum(axis=1, dtype=float)
        return np.sum(proj**2)

    coarse = max(np.arange(-6, 6.1, 0.5), key=score)
    angle = max(np.arange(coarse - 0.4, coarse + 0.41, 0.1), key=score)
    if abs(angle) > 0.06:
        gray = cv2.warpAffine(
            gray,
            cv2.getRotationMatrix2D((w / 2, h / 2), float(angle), 1),
            (w, h),
            flags=cv2.INTER_CUBIC,
            borderValue=255,
        )
    sharp = cv2.addWeighted(gray, 1.8, cv2.GaussianBlur(gray, (0, 0), 1.4), -0.8, 0)
    return cv2.cvtColor(sharp, cv2.COLOR_GRAY2RGB)


def ocr(image):
    image = enhance(upright(image))
    best = (-1, None)
    for k in (0, 2, 1, 3):
        im = np.ascontiguousarray(np.rot90(image, k))
        mask = cv2.threshold(cv2.cvtColor(im, cv2.COLOR_RGB2GRAY), 175, 255, cv2.THRESH_BINARY_INV)[
            1
        ]
        h, w = mask.shape
        # Use long nearly horizontal table borders for deskew.
        lines = cv2.HoughLinesP(mask, 1, np.pi / 720, 100, minLineLength=w * 0.35, maxLineGap=12)
        if lines is not None:
            angles = [
                np.degrees(np.arctan2(y2 - y, x2 - x))
                for x, y, x2, y2 in lines.reshape(-1, 4)
                if abs(y2 - y) < 0.14 * abs(x2 - x)
            ]
            if angles:
                im = cv2.warpAffine(
                    im,
                    cv2.getRotationMatrix2D((w / 2, h / 2), float(np.median(angles)), 1),
                    (w, h),
                    borderValue=(255, 255, 255),
                )
        res = engine()(im, use_cls=False)
        if not res.txts:
            continue
        score = len(
            re.findall(
                r"invoice|gstin|taxable|amount|quantity|total|supplier|rate|buyer|bill to",
                " ".join(res.txts),
                re.IGNORECASE,
            )
        )
        # OCR can read individual rotated boxes without correcting page coordinates.
        boxes = np.array(res.boxes, dtype=float)
        if np.sum(np.ptp(boxes[:, :, 1], axis=1)) > np.sum(np.ptp(boxes[:, :, 0], axis=1)):
            boxes = boxes[:, :, [1, 0]]
            boxes[:, :, 0] = h - boxes[:, :, 0]
            h, w = w, h
        top = [
            b[:, 1].mean()
            for b, t in zip(boxes, res.txts, strict=True)
            if re.search(r"^tax invoice|^bill of supply|^invoice no", t, re.IGNORECASE)
        ]
        bottom = [
            b[:, 1].mean()
            for b, t in zip(boxes, res.txts, strict=True)
            if re.search(r"grand total|total taxable|amount in words", t, re.IGNORECASE)
        ]
        if top and bottom and np.median(top) > np.median(bottom):
            boxes = np.array([w, h]) - boxes
        cells = [
            (float(b[:, 0].min()) / w * 800, float(b[:, 1].mean()) / w * 800, t)
            for b, t in zip(boxes, res.txts, strict=True)
        ]
        if score > best[0]:
            best = score, OCRCells(cells, res.scores)
        if score >= 5 or len(res.txts) < 2:
            break
    if not best[1]:
        raise LocalReadError("No text recognized")
    return best[1]


class DocumentCells(list):
    """Keep page boundaries for mapping and a flat sequence for validation."""

    def __init__(self, pages):
        self.pages = pages
        super().__init__(cell for page in pages for cell in page["cells"])
        if any(page["source"] == "ocr" for page in pages):
            self.scores = {
                cell: getattr(page["cells"], "scores", {}).get(cell, 1.0)
                for page in pages
                for cell in page["cells"]
            }


def read(data: bytes, mime: str):
    pages = []
    with _reader_lock:
        if mime == "application/pdf":
            with pdfium.PdfDocument(data) as pdf:
                if not 1 <= len(pdf) <= 10:
                    raise LocalReadError("Local reading supports one to ten pages")
                parser = DoclingPdfParser().load(BytesIO(data))
                for index, page in enumerate(pdf):
                    words = parser.get_page(index + 1).word_cells
                    if len(words) >= 12:
                        cells = [(c.rect.r_x0, -c.rect.r_y0, c.text) for c in words]
                        pages.append({"source": "text", "cells": cells})
                    else:
                        image = (
                            page.render(scale=1900 / max(page.get_size())).to_pil().convert("RGB")
                        )
                        pages.append({"source": "ocr", "cells": ocr(np.array(image))})
        else:
            with Image.open(BytesIO(data)) as src:
                if src.width * src.height > 20000000 or getattr(src, "n_frames", 1) != 1:
                    raise LocalReadError("Unsupported image size or frame count")
                image = ImageOps.exif_transpose(src).convert("RGB")
                image.thumbnail((1900, 1900))
                pages.append({"source": "ocr", "cells": ocr(np.array(image))})
    cells = DocumentCells(pages)
    return cells, min(getattr(cells, "scores", {}).values(), default=1.0)
