FROM aiogram/telegram-bot-api@sha256:518512f0ee347c5327967bb680262b516d205ddf62ad5cc6ac26a23c458d6594 AS telegram-api-build

FROM node:22-slim AS web-build

WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts ./scripts
COPY static ./static
RUN npm run build

FROM python:3.12-alpine3.21

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    AADI_BIND=0.0.0.0 \
    AADI_PUBLIC_API=1 \
    AADI_DB_PATH=/app/data/aadi.sqlite3 \
    VORTEX_SEED_DEMO_PRODUCTS=1 \
    VORTEX_UPLOAD_STORAGE=local \
    VORTEX_UPLOAD_STAGING_DIR=/tmp/vortex-upload-staging \
    VORTEX_TELEGRAM_CACHE_DIR=/tmp/vortex-telegram-cache \
    VORTEX_TELEGRAM_INGEST_DIR=/app/data/telegram-media

WORKDIR /app
RUN apk add --no-cache \
        ca-certificates \
        libgcc \
        libstdc++ \
        openssl \
        zlib
COPY --from=telegram-api-build /usr/local/bin/telegram-bot-api /usr/local/bin/telegram-bot-api
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY agent.py ./agent.py
COPY system_content.py ./system_content.py
COPY telegram_storage.py ./telegram_storage.py
COPY scripts/run_server.py ./scripts/run_server.py
COPY scripts/seed_shop_demo_products.py ./scripts/seed_shop_demo_products.py
COPY owner_diagnostics.py ./owner_diagnostics.py
COPY --from=web-build /build/static ./static

EXPOSE 8000
CMD ["python", "scripts/run_server.py"]
