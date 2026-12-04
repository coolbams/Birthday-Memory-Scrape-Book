# Stage 1: Build the React frontend bundle
FROM node:22-slim AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# Stage 2: Python runtime with uv + FastAPI serving API, uploads, and frontend/dist
FROM ghcr.io/astral-sh/uv:python3.15-trixie-slim AS runtime

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY .python-version pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY README.md ./
COPY src/ ./src/
RUN uv sync --locked --no-dev
RUN .venv/bin/python -c "import anyio.abc, fastapi"

COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

EXPOSE 8080

CMD [".venv/bin/uvicorn", "birthday_webpage.app:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips=*"]
