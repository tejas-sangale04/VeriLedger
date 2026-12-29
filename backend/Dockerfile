FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Download OCR weights at build time, before switching to the unprivileged user.
RUN python -c "from rapidocr import RapidOCR; RapidOCR()"

COPY app ./app

RUN useradd --create-home appuser
USER appuser

# Cloud Run sets $PORT (8080 by default).
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
