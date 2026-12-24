"""Känsliga ord (hälsa, sociala förhållanden, brott) som granskningsstöd – med hänsyn till sammanhang.

Listan styrs av användaren (Inställningar → Känsliga ord). Varje ord har en flagga `context`:

- context=False: entydiga ord ("diagnos", "LVU") flaggas alltid.
- context=True: tvetydiga ord ("beroende", "misstänkt", "placering") flaggas bara när meningen
  handlar om en person. "Personen har ett beroendeproblem" flaggas, men inte "Dokumentet är
  beroende av ett annat dokument".

En mening anses handla om en person om den innehåller ett namn (NER), ett personnummer, ett
personord ("hon", "klienten", "barnet" ...) eller ett annat känsligt ord.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from . import patterns
from .rules import Span

# Score utan respektive med personsammanhang. Tvetydiga ord utan sammanhang hamnar under
# standardtröskeln (0.6) och föreslås därför inte.
SCORE_STRONG = 0.65
SCORE_STRONG_CONTEXT = 0.8
SCORE_AMBIGUOUS = 0.4
SCORE_AMBIGUOUS_CONTEXT = 0.7

# Fasta uttryck där ordet aldrig syftar på något känsligt: "beroende på", "beroende av ett visst
# uppdrag", "beroende av att ...". (Ett beroende av något ämne skrivs utan artikel: "beroende av alkohol".)
_NEVER = re.compile(
    r"(?i)\bberoende\s+(?:på|av\s+(?:ett|en|att|om|hur|vad|vilk\w+|det|den|de|dem|dessa|denna|detta|"
    r"varandra|varann|varje|annat|andra|olika|vår|vårt|våra|er|ert|era|sin|sitt|sina|myndighet\w*|kommun\w*|"
    r"beslut\w*|uppdrag\w*|tillstånd\w*|finansiering\w*|bidrag\w*|vädr\w*|omständighet\w*)\b)"
)

_PERSON_WORDS = re.compile(
    r"(?i)\b(?:hon|han|hen|honom|henne|hans|hennes|hens|personen|personens|klienten|klientens|patienten|"
    r"patientens|eleven|elevens|barnet|barnets|barnen|den\s+enskilde?s?|sökanden|sökandens|den\s+sökande|"
    r"brukaren|brukarens|vårdnadshavar\w*|modern|moderns|fadern|faderns|mamma\w*|pappa\w*|maken|makan|"
    r"sambon?s?|arbetstagaren|arbetstagarens|den\s+anställde?s?|medarbetaren|den\s+unge?s?|ungdomen|"
    r"flickan|pojken|kvinnan|mannen|individen|den\s+misstänkte?s?|den\s+dömde?s?|målsägand\w*|"
    r"tilltalad\w*|utredd\w*|anmäld\w*|vederbörande)\b"
)
_SENTENCE_END = re.compile(r"[.!?](?=\s|$)|\n\s*\n")
_WINDOW = 250


@dataclass
class Term:
    term: str
    context: bool


def _compile(term: str) -> re.Pattern[str] | object | None:
    if patterns.is_pattern(term):
        try:
            return patterns.compile_pattern(term)
        except Exception:  # noqa: BLE001 – ogiltiga mönster stoppas redan när inställningarna sparas
            return None
    # Ordet och sammansättningar/böjningar som börjar med det: beroende → beroendet, beroendeproblem
    words = r"\s+".join(re.escape(w) for w in term.split())
    return re.compile(r"(?i)(?<!\w)" + words + r"\w*")


def _iter(p, text: str):
    if isinstance(p, re.Pattern):
        for m in p.finditer(text):
            yield m.start(), m.end()
    else:
        yield from patterns.find(p, text)


def _sentence(text: str, start: int, end: int) -> tuple[int, int]:
    lo = max(0, start - _WINDOW)
    s = lo
    for m in _SENTENCE_END.finditer(text, lo, start):
        s = m.end()
    m = _SENTENCE_END.search(text, end, min(len(text), end + _WINDOW))
    return s, (m.start() if m else min(len(text), end + _WINDOW))


def find(text: str, terms: list[Term], context_spans: list[Span]) -> list[Span]:
    """context_spans: fynd som visar att texten handlar om en person (namn, personnummer)."""
    hits: list[tuple[int, int, bool]] = []
    for t in terms:
        p = _compile(t.term)
        if p is None:
            continue
        hits.extend((s, e, t.context) for s, e in _iter(p, text))
    if not hits:
        return []

    out: list[Span] = []
    for start, end, needs_context in hits:
        if _NEVER.match(text, start):
            continue
        s0, s1 = _sentence(text, start, end)
        about_person = (
            any(c.start < s1 and c.end > s0 for c in context_spans)
            or _PERSON_WORDS.search(text, s0, s1) is not None
            or any(o_s < s1 and o_e > s0 and not (o_s < end and o_e > start) for o_s, o_e, _ in hits)
        )
        if needs_context:
            score = SCORE_AMBIGUOUS_CONTEXT if about_person else SCORE_AMBIGUOUS
        else:
            score = SCORE_STRONG_CONTEXT if about_person else SCORE_STRONG
        out.append(Span(start, end, "KANSLIG", score, "keyword"))
    return out
