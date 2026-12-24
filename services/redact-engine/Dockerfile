FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/models \
    NER_MODEL=KBLab/bert-base-swedish-cased-ner

WORKDIR /srv

# Torch för CPU (mycket mindre än CUDA-varianten)
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Ladda ner NER-modellen vid build så att tjänsten kan köras utan internet
ARG PRELOAD_MODEL=1
RUN if [ "$PRELOAD_MODEL" = "1" ]; then \
      python -c "import os; from transformers import AutoTokenizer, AutoModelForTokenClassification as M; n=os.environ['NER_MODEL']; AutoTokenizer.from_pretrained(n); M.from_pretrained(n)"; \
    fi

COPY app ./app

RUN mkdir -p /models && useradd --system --uid 10001 engine && chown -R engine /srv /models
USER engine

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
