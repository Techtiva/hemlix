"""redact-engine: intern tjänst för textextraktion, förslag och inbränd maskering."""
from __future__ import annotations

import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from typing import Literal

from pydantic import BaseModel, Field

from . import pdftext
from .detectors import names, ner, patterns, propagate, rules, sensitive
from .redact import Box, VerificationError, redact

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("redact-engine")

MAX_BYTES = 60 * 1024 * 1024
PROPAGATE_MIN_SCORE = 0.85  # bara säkra fynd sprids

ALL_CATEGORIES = [
    "PERSON", "PLATS", "ORGANISATION", "PERSONNUMMER", "SAMORDNINGSNUMMER", "TELEFON", "EPOST",
    "ADRESS", "POSTNUMMER", "KONTO", "IBAN", "REGNR", "IP", "DIARIENUMMER", "KANSLIG", "EGEN_TERM",
]

_state = {"ner": False}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _state["ner"] = ner.warmup()
    yield


app = FastAPI(title="redact-engine", lifespan=lifespan, docs_url=None, redoc_url=None)


def _norm_term(s: str) -> str:
    return " ".join(s.split()).strip(" .,;:()").casefold()


def _excluded(span_text: str, excluded: set[str], excluded_patterns: list | None = None) -> bool:
    """Ett fynd utesluts om dess text är ett undantagsord, ingår i en undantagsfras
    (t.ex. "Tekniska Institut" när "Exempelstads Tekniska Institut" är undantaget) eller i sin helhet
    matchar ett undantagsmönster (/.../)."""
    t = _norm_term(span_text)
    if not t:
        return False
    if any(t == e or f" {t} " in f" {e} " for e in excluded):
        return True
    raw = " ".join(span_text.split()).strip(" .,;:()")
    return any(patterns.fullmatch(p, raw) for p in excluded_patterns or [])


class SensitiveTermIn(BaseModel):
    term: str = Field(min_length=1, max_length=300)
    context: bool = False


class AnalyzeSettings(BaseModel):
    categories: list[str] = Field(default_factory=lambda: list(ALL_CATEGORIES))
    min_score: float = 0.6
    custom_terms: list[str] = Field(default_factory=list)
    exclude_terms: list[str] = Field(default_factory=list)
    # Känsliga ord; context=True betyder "flagga bara när meningen handlar om en person"
    sensitive_terms: list[SensitiveTermIn] = Field(default_factory=list, max_length=1000)


async def _read(file: UploadFile) -> bytes:
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Filen är för stor")
    if not data.startswith(b"%PDF"):
        raise HTTPException(415, "Endast PDF stöds av motorn")
    return data


@app.get("/health")
def health():
    return {"ok": True, "ner": _state["ner"]}


@app.post("/normalize")
async def normalize(file: UploadFile = File(...)):
    data = await _read(file)
    try:
        out = pdftext.normalize(data)
    except pdftext.PdfError as exc:
        raise HTTPException(422, str(exc)) from exc
    return Response(out, media_type="application/pdf")


@app.post("/analyze")
async def analyze(file: UploadFile = File(...), settings: str = Form("{}")):
    data = await _read(file)
    try:
        cfg = AnalyzeSettings.model_validate(json.loads(settings or "{}"))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(400, "Ogiltiga inställningar") from exc
    try:
        doc = pdftext.open_pdf(data)
    except pdftext.PdfError as exc:
        raise HTTPException(422, str(exc)) from exc

    pages = pdftext.extract(doc)
    doc.close()
    enabled = set(cfg.categories)
    excluded = {_norm_term(t) for t in cfg.exclude_terms if t.strip() and not patterns.is_pattern(t)}
    excluded_patterns = patterns.compile_all(cfg.exclude_terms)
    suggestions = []

    # 1. Detektera per sida
    page_spans: list[list[rules.Span]] = []
    for page in pages:
        spans = rules.find_rules(page.text) + rules.find_custom_terms(page.text, cfg.custom_terms)
        if _state["ner"]:
            spans += ner.find_entities(page.text, page.block_breaks)
            spans += names.expand(page.text, spans)  # "Holm" → "Sami Holm"
            spans = names.drop_calendar_words(page.text, spans)  # "Jan", "Mar" i en månadstabell
        spans += names.find_listed(page.text)  # egna namnlistor (valfritt)
        # Känsliga ord bedöms i sitt sammanhang: handlar meningen om en person?
        person_context = [
            s for s in spans
            if s.category in ("PERSON", "PERSONNUMMER", "SAMORDNINGSNUMMER") and s.score >= 0.6
        ]
        terms = [sensitive.Term(t.term.strip(), t.context) for t in cfg.sensitive_terms if t.term.strip()]
        spans += sensitive.find(page.text, terms, person_context)
        page_spans.append(spans)

    # 2. Sprid säkra NER-fynd i hela dokumentet: ett namn som hittats på ett ställe markeras
    #    överallt där det förekommer (modellen kan missa det i sämre kontext).
    known = propagate.collect(pages, page_spans, min_score=max(cfg.min_score, PROPAGATE_MIN_SCORE))
    for page, spans in zip(pages, page_spans):
        spans += propagate.find(page.text, known)

    # 3. Filtrera på inställningar och gör förslag (ett ord tillhör högst ett förslag)
    for page, spans in zip(pages, page_spans):
        spans = [
            s for s in spans
            if s.category in enabled and s.score >= cfg.min_score
            and not _excluded(page.text[s.start : s.end], excluded, excluded_patterns)
        ]
        # Högst säkerhet först; ett ord tillhör högst ett förslag.
        spans.sort(key=lambda s: (s.score, s.end - s.start), reverse=True)
        claimed: set[str] = set()
        for s in spans:
            words = [w for w in pdftext.words_in_span(page, s.start, s.end) if w.id not in claimed]
            if not words:
                continue
            claimed.update(w.id for w in words)
            suggestions.append(
                {
                    "page": page.index,
                    "word_ids": [w.id for w in words],
                    "category": s.category,
                    "score": round(s.score, 3),
                    "detector": s.detector,
                }
            )

    has_text = any(p.words for p in pages)
    return {
        "page_count": len(pages),
        "has_text_layer": has_text,
        "ner_enabled": _state["ner"],
        "pages": [
            {
                "index": p.index,
                "width": p.width,
                "height": p.height,
                "words": [{"id": w.id, "text": w.text, "bbox": w.bbox} for w in p.words],
            }
            for p in pages
        ],
        "suggestions": suggestions,
    }


class PatternsIn(BaseModel):
    terms: list[str] = Field(default_factory=list, max_length=1000)


@app.post("/validate-patterns")
def validate_patterns(body: PatternsIn):
    """Kontrollerar användarens /mönster/ innan inställningarna sparas."""
    return {"errors": patterns.validate(body.terms)}


class BoxIn(BaseModel):
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    kind: Literal["word", "area"] = "area"


@app.post("/redact")
async def redact_endpoint(file: UploadFile = File(...), boxes: str = Form(...)):
    data = await _read(file)
    try:
        parsed = [BoxIn.model_validate(b) for b in json.loads(boxes)]
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(400, "Ogiltiga rutor") from exc
    try:
        out = redact(data, [Box(**b.model_dump()) for b in parsed])
    except pdftext.PdfError as exc:
        raise HTTPException(422, str(exc)) from exc
    except VerificationError as exc:
        log.error("Verifiering misslyckades: %s", exc)
        raise HTTPException(500, str(exc)) from exc
    return Response(out, media_type="application/pdf")
