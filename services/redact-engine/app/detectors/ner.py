"""Svensk NER med KB-BERT (KBLab/bert-base-swedish-cased-ner). Körs helt lokalt."""
from __future__ import annotations

import logging
import os
import re
import threading

from .rules import Span

log = logging.getLogger(__name__)

_MODEL = os.environ.get("NER_MODEL", "KBLab/bert-base-swedish-cased-ner")
_ENABLED = os.environ.get("NER_ENABLED", "1") == "1"
_MAX_TOKENS = 400  # marginal till BERT:s gräns på 512 (inkl. specialtokens)

_LABELS = {"PER": "PERSON", "LOC": "PLATS", "ORG": "ORGANISATION"}

_pipe = None
_lock = threading.Lock()


def _get_pipe():
    global _pipe
    if _pipe is None:
        with _lock:
            if _pipe is None:
                from transformers import pipeline

                log.info("Laddar NER-modell %s", _MODEL)
                _pipe = pipeline("token-classification", model=_MODEL, aggregation_strategy="simple")
    return _pipe


def warmup() -> bool:
    if not _ENABLED:
        return False
    try:
        _get_pipe()
        return True
    except Exception:  # noqa: BLE001
        log.exception("NER-modellen kunde inte laddas; endast regler används")
        return False


def _chunks(pipe, text: str):
    """Delar texten i bitar om högst _MAX_TOKENS tokens (mätt med modellens tokenizer),
    helst vid blanksteg/radbrytning, och returnerar (teckenoffset, bit)."""
    enc = pipe.tokenizer(text, add_special_tokens=False, return_offsets_mapping=True)
    offsets = enc["offset_mapping"]
    i = 0
    while i < len(offsets):
        j = min(i + _MAX_TOKENS, len(offsets))
        if j < len(offsets):
            # backa till en token som börjar efter blanksteg, så att ord inte delas
            k = j
            while k > i + _MAX_TOKENS // 2 and not text[offsets[k][0] - 1 : offsets[k][0]].isspace():
                k -= 1
            if k > i + _MAX_TOKENS // 2:
                j = k
        start, end = offsets[i][0], offsets[j - 1][1]
        yield start, text[start:end]
        i = j


def find_entities(text: str, block_breaks: list[int] | None = None) -> list[Span]:
    """block_breaks: positioner (separatortecken) mellan layoutblock. De ersätts med punkt i den
    text modellen ser, så att t.ex. en rubrik och ett namn på raden under inte läses som en fras.
    Längden är oförändrad, så teckenoffset stämmer fortfarande mot originaltexten."""
    if not _ENABLED or not text.strip():
        return []
    if block_breaks:
        chars = list(text)
        for b in block_breaks:
            if 0 <= b < len(chars) and chars[b].isspace():
                chars[b] = "."
        text = "".join(chars)
    pipe = _get_pipe()
    spans = _run(pipe, text)

    # Fynd som sträcker sig över en radbrytning ("Försäkringskassan\nSami Holm" som en organisation)
    # är oftast två olika saker på var sin rad. Läs då om de berörda raderna var för sig.
    crossing = [s for s in spans if "\n" in text[s.start : s.end]]
    if crossing:
        spans = [s for s in spans if s not in crossing]
        lines: set[tuple[int, int]] = set()
        for s in crossing:
            a = text.rfind("\n", 0, s.start) + 1
            while a < s.end:
                b = text.find("\n", a)
                b = len(text) if b < 0 else b
                lines.add((a, b))
                a = b + 1
        for a, b in sorted(lines):
            if text[a:b].strip():
                spans.extend(
                    s for s in _run(pipe, text[a:b], a)
                    if not any(o.start < s.end and o.end > s.start for o in spans)
                )
    spans += _caps_names(pipe, text, spans)
    return spans


# Två–fyra ord med bara versaler på samma rad: "LINA BERGSTRÖM", "ANNA-KARIN SVENSSON"
_CAPS_RUN = re.compile(r"(?<!\w)[^\W\d_a-zåäöé]{2,}(?:[-'’][^\W\d_a-zåäöé]{2,})?(?:[ \t]+[^\W\d_a-zåäöé]{2,}(?:[-'’][^\W\d_a-zåäöé]{2,})?){1,3}(?!\w)")


def _caps_names(pipe, text: str, found: list[Span]) -> list[Span]:
    """Namn skrivna med versaler (vanligt i namnförtydliganden och formulär) känns inte igen i
    löptexten. Varje sådan rad läses därför om med namnen i normal skrift ("Lina Bergström"); bara
    personnamn som täcker versalorden tas med. Längden är densamma, så offset stämmer."""
    out: list[Span] = []
    for m in _CAPS_RUN.finditer(text):
        if any(c.isalpha() and not c.isupper() for c in m.group()) or not any(c.isalpha() for c in m.group()):
            continue
        if any(o.start < m.end() and o.end > m.start() for o in found + out):
            continue
        a = text.rfind("\n", 0, m.start()) + 1
        b = text.find("\n", m.end())
        b = len(text) if b < 0 else b
        titled = m.group().title()
        if len(titled) != len(m.group()):
            continue
        line = text[a : m.start()] + titled + text[m.end() : b]
        for s in _run(pipe, line, a):
            if s.category == "PERSON" and s.start < m.end() and s.end > m.start():
                # hela ord: modellen klipper ibland sista ordet ("Lina Bergs")
                words = [(m.start() + w.start(), m.start() + w.end()) for w in re.finditer(r"\S+", m.group())]
                hit = [w for w in words if w[0] < s.end and w[1] > s.start]
                out.append(Span(min(s.start, hit[0][0]), max(s.end, hit[-1][1]), "PERSON", s.score, "ner"))
                break
    return out


def _run(pipe, text: str, line_offset: int = 0) -> list[Span]:
    spans: list[Span] = []
    for offset, chunk in _chunks(pipe, text):
        if not chunk.strip():
            continue
        try:
            entities = pipe(chunk)
        except Exception:  # noqa: BLE001 – en trasig bit ska inte fälla hela analysen
            log.exception("NER misslyckades för en textbit (%d tecken); hoppar över den", len(chunk))
            continue
        for ent in entities:
            group = str(ent.get("entity_group", ""))
            base = group.split("/")[0]
            cat = _LABELS.get(base)
            if not cat:
                continue
            spans.append(
                Span(line_offset + offset + int(ent["start"]), line_offset + offset + int(ent["end"]), cat, float(ent["score"]), "ner")
            )
    return spans
