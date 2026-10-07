FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    AADI_BIND=0.0.0.0

WORKDIR /app
COPY agent.py ./agent.py
COPY static ./static

EXPOSE 8000
CMD ["python", "agent.py"]
