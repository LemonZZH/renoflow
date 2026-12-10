FROM python:3.13-slim
WORKDIR /app
COPY server/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server/app ./app
COPY server/alembic.ini ./alembic.ini
COPY server/alembic ./alembic
COPY ai-prompts ./ai-prompts
COPY examples/kb ./examples/kb
COPY scripts/backup.py scripts/restore.py scripts/manage-staff.py ./scripts/
ENV AI_PROMPTS_DIR=/app/ai-prompts PYTHONUNBUFFERED=1
RUN mkdir -p /app/data/uploads && useradd --uid 10001 --create-home renoflow && chown -R renoflow:renoflow /app/data
USER renoflow
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
