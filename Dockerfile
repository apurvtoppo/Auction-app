# One container for the whole app: the built React frontend is served by the FastAPI server,
# so pages, API and WebSockets share one origin and one public URL.

FROM node:22-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    APP_ENV=production \
    FRONTEND_DIST=/app/frontend_dist \
    DATABASE_URL=sqlite:////app/data/auction.db
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend /frontend/dist ./frontend_dist
RUN mkdir -p /app/data && useradd --create-home appuser && chown -R appuser /app
USER appuser
EXPOSE 8000
# Hosts set PORT; seed_demo is safe to run on every start (it leaves existing data alone).
CMD ["sh", "-c", "python -m app.seed_demo && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
