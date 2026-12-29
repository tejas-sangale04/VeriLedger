from functools import lru_cache
from io import BytesIO
from threading import Lock

import cv2 as cv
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


def prepare(img):

    # Maximize horizontal ink projection to align text baselines.
    h, w = img.shape

    def rotate(a, im, fill):
        return cv.warpAffine(
            im,
            cv.getRotationMatrix2D((w / 2, h / 2), float(a), 1),
            (w, h),
            borderValue=fill,
            flags=cv.INTER_CUBIC,
        )

    mask = np.uint8(cv.GaussianBlur(img, (3, 3), 0) < 165)

    def score(a):
        return np.sum(np.diff(rotate(a, mask, 0).sum(axis=1, dtype=float)) ** 2)

    a = max(np.arange(-5, 5.1, 0.25), key=score)
    a = max(np.arange(a - 0.2, a + 0.21, 0.05), key=score)
    im = rotate(a, img, 255)
    im = cv.resize(im, None, fx=2, fy=2, interpolation=cv.INTER_CUBIC)
    im = cv.GaussianBlur(im, (3, 3), 0.8)
    im = cv.addWeighted(im, 2, cv.GaussianBlur(im, (0, 0), 2.4), -1, 0)
    return np.clip((im.astype(float) - 24) * 1.28, 0, 255).astype("uint8"), a


class OCRCells(list):
    """Retain per-box recognition evidence alongside the mapper's coordinate triples."""

    def __init__(self, cells, scores):
        super().__init__(cells)
        self.scores = {cell: float(score) for cell, score in zip(cells, scores, strict=True)}


def read(data: bytes, mime: str):
    """Return positioned words and a conservative recognition score for one page."""
    with _reader_lock:
        if mime == "application/pdf":
            with pdfium.PdfDocument(data) as pdf:
                if len(pdf) != 1:
                    raise LocalReadError("Multiple pages require whole-document extraction")
                doc = DoclingPdfParser().load(BytesIO(data))
                words = doc.get_page(1).word_cells
                if len(words) >= 12:
                    return [(c.rect.r_x0, -c.rect.r_y0, c.text) for c in words], 1.0
                page = pdf[0]
                scale = min(2, 1600 / max(page.get_size()))
                image = page.render(scale=scale).to_pil().convert("L")
        else:
            with Image.open(BytesIO(data)) as src:
                if src.width * src.height > 20000000 or getattr(src, "n_frames", 1) != 1:
                    raise LocalReadError("Unsupported image size or frame count")
                image = ImageOps.exif_transpose(src).convert("L")
        image.thumbnail((1600, 1600))
        img, _ = prepare(np.asarray(image))
        res = engine()(cv.cvtColor(img, cv.COLOR_GRAY2BGR))
        if not res.txts:
            raise LocalReadError("No text recognized")
        scale = 720 / img.shape[1]
        cells = [
            (float(b[:, 0].min()) * scale, float(b[:, 1].mean()) * scale, s)
            for b, s in zip(res.boxes, res.txts, strict=True)
        ]
        return OCRCells(cells, res.scores), min(float(score) for score in res.scores)
