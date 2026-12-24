"""Dokumentövergripande konsekvens: säkra NER-fynd (namn, organisationer, platser) letas upp
överallt i dokumentet, så att samma namn inte maskeras på ett ställe men missas på ett annat."""
from __future__ import annotations

import re

from .rules import Span

_NER_CATEGORIES = {"PERSON", "ORGANISATION", "PLATS"}
_MIN_LEN = 3


def _norm(s: str) -> str:
    return " ".join(s.split())


def collect(pages, page_spans: list[list[Span]], min_score: float) -> dict[str, tuple[str, float]]:
    """Returnerar {normaliserad text: (kategori, score)} för säkra NER-fynd."""
    known: dict[str, tuple[str, float]] = {}
    for page, spans in zip(pages, page_spans):
        for s in spans:
            if s.detector not in ("ner", "name-expand", "namelist") or s.category not in _NER_CATEGORIES or s.score < min_score:
                continue
            text = _norm(page.text[s.start : s.end]).strip(" .,;:()")
            if len(text) < _MIN_LEN or not any(c.isalpha() for c in text):
                continue
            prev = known.get(text)
            if prev is None or s.score > prev[1]:
                known[text] = (s.category, s.score)
    return known


def find(text: str, known: dict[str, tuple[str, float]]) -> list[Span]:
    spans: list[Span] = []
    for term, (category, score) in known.items():
        # Tillåt valfritt blanksteg/radbrytning mellan orden (namn kan brytas över rader)
        pattern = r"(?<!\w)" + r"\s+".join(re.escape(p) for p in term.split()) + r"(?!\w)"
        for m in re.finditer(pattern, text):
            spans.append(Span(m.start(), m.end(), category, score, "propagated"))
    return spans
