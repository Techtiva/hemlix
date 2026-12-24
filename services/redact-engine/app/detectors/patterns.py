"""Användarens egna reguljära uttryck i söktermer och undantag.

En term skriven som /mönster/ tolkas som reguljärt uttryck (Python-syntax), t.ex. /DNR-\\d+/.
Allt annat är vanlig text. Mönstren kommer från användare, så de körs med tidsgräns (modulen
`regex`) för att ett illa skrivet uttryck inte ska kunna låsa analysen, och med begränsad
träfflängd så att t.ex. /.*/ inte maskerar hela sidor.
"""
from __future__ import annotations

import logging
from collections.abc import Iterator

import regex

log = logging.getLogger("redact-engine")

MAX_PATTERN_LEN = 300
MAX_MATCH_LEN = 200
TIMEOUT_S = 1.0
FLAGS = regex.IGNORECASE | regex.V0


def is_pattern(term: str) -> bool:
    t = term.strip()
    return len(t) > 2 and t.startswith("/") and t.endswith("/")


def compile_pattern(term: str) -> regex.Pattern[str]:
    body = term.strip()[1:-1]
    if len(body) > MAX_PATTERN_LEN:
        raise ValueError(f"mönstret är längre än {MAX_PATTERN_LEN} tecken")
    pattern = regex.compile(body, FLAGS)
    if pattern.fullmatch("", timeout=TIMEOUT_S):
        raise ValueError("mönstret matchar tom text – använd t.ex. + i stället för *")
    return pattern


def validate(terms: list[str]) -> list[dict[str, str]]:
    errors = []
    for t in terms:
        if not is_pattern(t):
            continue
        try:
            compile_pattern(t)
        except (regex.error, ValueError, TimeoutError) as exc:
            errors.append({"term": t.strip(), "error": str(exc)})
    return errors


def compile_all(terms: list[str]) -> list[regex.Pattern[str]]:
    """Kompilerar giltiga mönster; ogiltiga hoppas över (de stoppas normalt redan när inställningarna sparas)."""
    out = []
    for t in terms:
        if not is_pattern(t):
            continue
        try:
            out.append(compile_pattern(t))
        except (regex.error, ValueError, TimeoutError) as exc:
            log.warning("Ogiltigt mönster hoppas över: %s", exc)
    return out


def find(pattern: regex.Pattern[str], text: str) -> Iterator[tuple[int, int]]:
    try:
        for m in pattern.finditer(text, timeout=TIMEOUT_S):
            if 0 < m.end() - m.start() <= MAX_MATCH_LEN:
                yield m.start(), m.end()
    except TimeoutError:
        log.warning("Mönster avbröts efter %.1f s (för komplext)", TIMEOUT_S)


def fullmatch(pattern: regex.Pattern[str], text: str) -> bool:
    try:
        return pattern.fullmatch(text, timeout=TIMEOUT_S) is not None
    except TimeoutError:
        return False
