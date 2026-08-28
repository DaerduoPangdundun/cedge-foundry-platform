FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MODEL_RUNTIME_HOST=0.0.0.0 \
    MODEL_RUNTIME_PORT=8801 \
    MODEL_RUNTIME_FRAMEWORKS=sklearn,onnx \
    MODEL_ARTIFACT_DIR=/model-artifacts \
    PLATFORM_DATASET_DIR=/data/ai_dataset

WORKDIR /runtime
COPY apps/model-runtime-for-model-studio/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --requirement requirements.txt
COPY apps/model-runtime-for-model-studio/app.py ./app.py

RUN mkdir -p /model-artifacts /data/ai_dataset && useradd --create-home --shell /usr/sbin/nologin modelruntime \
  && chown -R modelruntime:modelruntime /model-artifacts /runtime

USER modelruntime
EXPOSE 8801
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8801/health', timeout=3).read()"

CMD ["python", "app.py"]
