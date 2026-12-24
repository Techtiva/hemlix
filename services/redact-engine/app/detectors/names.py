"""Komplement till NER för personnamn.

1. Utvidgning: KB-BERT hittar ibland bara en del av ett namn ("Holm" i "Sami Holm"), särskilt
   ovanliga och utländska namn. Ett hittat personnamn utvidgas därför med angränsande ord på
   samma rad som ser ut som namndelar (stor begynnelsebokstav, inte ett vanligt ord eller en titel).

2. Namnlistor (valfritt): textfiler med ett namn per rad i NAMES_DIR (standard /srv/data/names).
   Två–fyra namnlika ord i följd på samma rad där det första finns i listan räknas som ett namn,
   även om modellen missat det. Ett ensamt ord räcker inte – många namn är också vanliga ord
   ("Hope", "Sol", "Vilja").
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

import regex

from .rules import Span

log = logging.getLogger("redact-engine")

NAMES_DIR = Path(os.environ.get("NAMES_DIR", "/srv/data/names"))

# Ett namnlikt ord: stor bokstav följd av små (alla alfabet), ev. med bindestreck/apostrof:
# Sami, Holm, Al-Hassan, O'Brien, Nguyễn, Øyvind
_TOKEN = regex.compile(r"\p{Lu}[\p{Ll}\p{M}]+(?:['’\-]\p{Lu}?[\p{Ll}\p{M}]+)*")
# Mellan två namndelar: blanksteg/tab på samma rad (aldrig radbrytning eller skiljetecken)
_GAP = regex.compile(r"[ \t]{1,3}")

# Ord med stor bokstav som inte är namn: titlar, roller, rubriker, vanliga meningsinledningar.
_STOP = {
    w.casefold()
    for w in """
    Ombud Sökande Sökanden Handläggare Kontakt Kontakta Kontaktperson Ring Ringde Mötet Möte Namn Förnamn Efternamn Tilltalsnamn Till Från Hej Med
    Enligt Av Och I På Den Det Denna Detta Som Är Har Hade Var Om Vid Efter Under Inför Mot Hos Utan Samt
    Herr Fru Fröken Dr Doktor Läkare Sjuksköterska Socialsekreterare Kurator Rektor Chef Enhetschef VD
    Advokat Jurist Domare Polis Åklagare Handledare Mentor Lärare Elev Klient Patient Barn Mamma Pappa
    Mor Far Make Maka Sambo Vårdnadshavare Förälder Målsägande Tilltalad Vittne Arbetsgivare Arbetstagare
    Mvh Hälsningar Vänliga Vänligen Tack Datum Ärende Beslut Angående Ang Ref Kopia Tel Telefon Mobil
    Adress Underskrift Namnförtydligande Personnummer Bilaga Sida Sid Bilagor Diarienummer Dnr
    Januari Februari Mars April Maj Juni Juli Augusti September Oktober November December
    Måndag Tisdag Onsdag Torsdag Fredag Lördag Söndag Idag Igår Imorgon
    Kommun Kommunen Region Regionen Myndighet Myndigheten Förvaltning Förvaltningen Avdelning Avdelningen
    Enheten Socialtjänsten Försäkringskassan Arbetsförmedlingen Skatteverket Polisen Domstol Tingsrätt
    Sverige Svensk Svenska Stockholm Göteborg Malmö Uppsala
    """.split()
}

_MAX_EXTRA = 3  # högst så många ord läggs till på varje sida

# Månader och veckodagar (även förkortade) som modellen ibland tar för förnamn: "Jan", "Mar" i en
# tabell med månadsrader. Ett namn som "Jan Svensson" påverkas inte – bara när ordet står ensamt.
_CALENDAR = {
    w.casefold()
    for w in """
    jan januari feb febr februari mar mars apr april maj jun juni jul juli aug augusti sep sept september
    okt oktober nov november dec december mån måndag tis tisdag ons onsdag tor tors torsdag fre fredag
    lör lördag sön söndag
    """.split()
}


def drop_calendar_words(text: str, spans: list[Span]) -> list[Span]:
    """Tar bort personnamn som bara består av en månad/veckodag, om inget längre namn täcker dem."""
    def lone(s: Span) -> bool:
        return s.category == "PERSON" and text[s.start : s.end].strip(" .,;:()").casefold() in _CALENDAR

    longer = [s for s in spans if s.category == "PERSON" and not lone(s)]
    return [
        s for s in spans
        if not lone(s) or any(o.start <= s.start and o.end >= s.end for o in longer)
    ]


def _load_names() -> set[str]:
    names: set[str] = set()
    if NAMES_DIR.is_dir():
        for f in sorted(NAMES_DIR.glob("*.txt")):
            try:
                for line in f.read_text(encoding="utf-8", errors="ignore").splitlines():
                    n = line.split(";")[0].split(",")[0].strip()
                    if len(n) >= 2 and not n.startswith("#"):
                        names.add(n.casefold())
            except OSError:
                log.exception("Kunde inte läsa namnlistan %s", f)
    if names:
        log.info("Namnlistor: %d namn inlästa från %s", len(names), NAMES_DIR)
    return names


_NAMES = _load_names()


def known_name(word: str) -> bool:
    return word.casefold() in _NAMES


def _is_name_part(word: str) -> bool:
    return word.casefold() not in _STOP and len(word) >= 2


def _tokens(text: str):
    return [(m.start(), m.end(), m.group()) for m in _TOKEN.finditer(text)]


def expand(text: str, spans: list[Span]) -> list[Span]:
    """Utvidgar NER-hittade personnamn med angränsande namndelar på samma rad."""
    persons = [s for s in spans if s.category == "PERSON" and s.detector == "ner"]
    if not persons:
        return []
    other = [s for s in spans if s.category in ("ORGANISATION", "PLATS") and s.detector == "ner"]
    toks = _tokens(text)
    out: list[Span] = []
    for p in persons:
        idx = [i for i, (a, b, _) in enumerate(toks) if a < p.end and b > p.start]
        if not idx:
            continue
        lo, hi = idx[0], idx[-1]
        start, end = min(p.start, toks[lo][0]), max(p.end, toks[hi][1])

        def ok(i: int, gap_from: int, gap_to: int) -> bool:
            a, b, w = toks[i]
            if not _is_name_part(w) or not _GAP.fullmatch(text, gap_from, gap_to):
                return False
            return not any(o.start < b and o.end > a for o in other)

        n = 0
        while lo > 0 and n < _MAX_EXTRA and ok(lo - 1, toks[lo - 1][1], start):
            lo -= 1
            start = toks[lo][0]
            n += 1
        n = 0
        while hi + 1 < len(toks) and n < _MAX_EXTRA and ok(hi + 1, end, toks[hi + 1][0]):
            hi += 1
            end = toks[hi][1]
            n += 1
        if (start, end) != (p.start, p.end):
            out.append(Span(start, end, "PERSON", p.score, "name-expand"))  # samma score: det längre namnet vinner
    return out


def find_listed(text: str) -> list[Span]:
    """Namn ur namnlistorna: 2–4 namnlika ord i följd på samma rad, det första i listan."""
    if not _NAMES:
        return []
    toks = _tokens(text)
    out: list[Span] = []
    i = 0
    while i < len(toks):
        j = i
        while (
            j + 1 < len(toks)
            and j - i < 3
            and _GAP.fullmatch(text, toks[j][1], toks[j + 1][0])
            and _is_name_part(toks[j + 1][2])
        ):
            j += 1
        run = toks[i : j + 1]
        # Börja vid första kända namnet ("Kontakt Sami Holm" → "Sami Holm"); efterföljande
        # namnlika ord (oftast efternamn) får följa med även om de inte finns i listan.
        while run and not known_name(run[0][2]):
            run = run[1:]
        if len(run) >= 2:
            out.append(Span(run[0][0], run[-1][1], "PERSON", 0.85, "namelist"))
            i = j + 1
        else:
            i += 1
    return out
