"""Regelbaserade detektorer för svenska personuppgifter och sekretessnära uppgifter."""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

from . import patterns


@dataclass
class Span:
    start: int
    end: int
    category: str
    score: float
    detector: str


def _luhn_ok(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(digits):
        n = int(ch) * (2 if i % 2 == 0 else 1)
        total += n - 9 if n > 9 else n
    return total % 10 == 0


def _valid_date(yy: int, mm: int, dd: int) -> bool:
    for century in (1900, 2000):
        try:
            date(century + yy, mm, dd)
            return True
        except ValueError:
            continue
    return False


_SEP = r"[-+\u2010-\u2015\u2212_]"  # bindestreck, tankstreck, minus, understreck (vanligt i formulär)

# Sammanhängande: 121212-1212, 19121212-1212, 1212121212, 121212 1212
_PNR = re.compile(r"(?<![\d-])(?:(?:19|20)(\d{2})|(\d{2}))(\d{2})(\d{2})\s?(" + _SEP + r")?\s?(\d{4})(?!\d)")

# Utspritt i formulärrutor där varje siffra är ett eget ord: "8 8 1 1 1 0 – 7 8 1 2"
_PNR_SPACED = re.compile(
    r"(?<![\d\w])((?:\d\s+){5}\d|(?:\d\s+){7}\d)\s*(" + _SEP + r")?\s*(\d\s+\d\s+\d\s+\d)(?![\w\d])"
)


def _classify(date_digits: str, last4: str, has_sep: bool) -> tuple[str, float] | None:
    """Kontrollerar datum (och samordningsnummer) samt kontrollsiffra.
    Ett nummer med giltigt datum och personnummerform men fel kontrollsiffra (t.ex. felskrivet eller
    påhittat) föreslås med lägre säkerhet om det har skiljetecken – hellre ett förslag för mycket."""
    yy, mm, dd = date_digits[-6:-4], date_digits[-4:-2], date_digits[-2:]
    day = int(dd)
    if day > 60 and _valid_date(int(yy), int(mm), day - 60):
        category = "SAMORDNINGSNUMMER"
    elif _valid_date(int(yy), int(mm), day):
        category = "PERSONNUMMER"
    else:
        return None
    if _luhn_ok(f"{yy}{mm}{dd}{last4}"):
        return category, 0.99
    return (category, 0.7) if has_sep else None


def find_personnummer(text: str) -> list[Span]:
    spans: list[Span] = []
    for m in _PNR.finditer(text):
        yy = m.group(1) or m.group(2)
        hit = _classify(f"{yy}{m.group(3)}{m.group(4)}", m.group(6), bool(m.group(5)))
        if hit:
            spans.append(Span(m.start(), m.end(), hit[0], hit[1], "rule"))
    for m in _PNR_SPACED.finditer(text):
        date_digits = re.sub(r"\s", "", m.group(1))
        if len(date_digits) == 8 and date_digits[:2] not in ("19", "20"):
            continue
        hit = _classify(date_digits, re.sub(r"\s", "", m.group(3)), True)  # rutformen är i sig ett starkt tecken
        if hit:
            spans.append(Span(m.start(), m.end(), hit[0], hit[1], "rule"))
    return spans


# Slutled för gatunamn (längst först så att "vägen" väljs före "väg")
_STREET_SUFFIXES = sorted([
    "gatan", "gata", "vägen", "väg", "gränd", "gränden", "stigen", "stig", "torget", "torg", "allén", "allé",
    "backen", "backe", "plan", "planen", "leden", "led", "stråket", "stråk", "platsen", "plats", "slingan",
    "slinga", "gången", "gång", "ringen", "höjden", "höjd", "bryggan", "kajen", "kaj", "parken", "hagen",
    "svängen", "liden", "lid", "esplanaden", "kroken", "krok", "viken", "vik", "udden", "ängen", "lunden",
    "tået", "vägen", "promenaden", "trappan", "kullen", "torpet", "gärdet", "berget", "dalen", "strand",
    "stranden", "holmen", "byn", "terrassen", "terrass", "täppan", "täppa", "raden", "vallen", "gården",
    "myren", "lyckan", "vreten", "löten", "åsen", "fältet", "rundan", "kajen", "torgen", "bodarna", "vägar",
], key=len, reverse=True)

# Gatutyp som eget ord efter ett eller flera namnord: "Dag Hammarskjölds Väg", "Mörka Kroken", "Lugna Gatan"
_STREET_WORDS = sorted([
    "Väg", "Vägen", "Gata", "Gatan", "Gränd", "Gränden", "Backe", "Backen", "Allé", "Allén", "Led", "Leden",
    "Stig", "Stigen", "Torg", "Torget", "Plan", "Kroken", "Raden", "Vallen", "Promenaden", "Stråket", "Gången",
    "Kajen", "Terrassen", "Täppan", "Slingan", "Ringen", "Hagen", "Esplanaden", "Trappan", "Bryggan",
], key=len, reverse=True)
_HOUSE_NO = r"[ \t]+\d{1,4}(?:[ \t]?[A-Z]|[a-z])?(?:[ \t]*,?[ \t]*(?:lgh|lägenhet)\.?[ \t]*\d{4})?(?!\w)"

_SIMPLE: list[tuple[str, re.Pattern[str], float]] = [
    ("EPOST", re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), 0.99),
    (
        # Bara blanksteg/bindestreck inom numret (aldrig radbrytning: tabellceller som "750,00\n202008"
        # är inget telefonnummer), och inte efter decimalkomma/punkt ("750,00").
        "TELEFON",
        re.compile(
            r"(?<![\w+,.])(?:\+46|0046|0)[ \t]?(?:\(0\))?[ \t]?\d{1,3}(?:[ \t]?[-‐-–][ \t]?|[ \t]?)\d{2,3}"
            r"(?:[ \t-]?\d{2,3}){1,2}(?![\d,.]\d|\d)"
        ),
        0.9,
    ),
    ("IBAN", re.compile(r"\bSE\d{2}(?:\s?\d{4}){5}\b"), 0.99),
    ("KONTO", re.compile(r"(?i)\b(?:bankgiro|bg|plusgiro|pg)[:\s]*\d{1,8}-\d{1,4}\b"), 0.9),
    ("KONTO", re.compile(r"\b\d{4}[\s-]\d{1,2}[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{0,3}\b"), 0.6),
    ("ADRESS", re.compile(
        r"\b(?:[A-ZÅÄÖ][a-zåäöé]+[ \t])?[A-ZÅÄÖ][a-zåäöé]*(?:" + "|".join(_STREET_SUFFIXES) + r")"
        + _HOUSE_NO
    ), 0.85),
    ("ADRESS", re.compile(
        r"\b(?:[A-ZÅÄÖ][a-zåäöé]+[ \t]){1,3}(?:" + "|".join(_STREET_WORDS) + r")" + _HOUSE_NO
    ), 0.85),
    ("ADRESS", re.compile(r"(?i)\b(?:box|postbox)[ \t]+\d{1,6}\b"), 0.8),
    ("POSTNUMMER", re.compile(r"\b\d{3}[ \t]?\d{2}[ \t]+[A-ZÅÄÖ][A-ZÅÄÖa-zåäö]+\b"), 0.8),
    ("REGNR", re.compile(r"\b[A-HJ-PR-UW-ZÅÄÖ]{3}\s?\d{2}[A-HJ-PR-UW-Z0-9]\b"), 0.7),
    ("IP", re.compile(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b"), 0.9),
]

# Adressblock: en rad med "namn + nummer" direkt ovanför en rad med postnummer och ort är nästan
# alltid en gatuadress, oavsett gatunamn ("Lärkslingan 40", "Storgärdet 12", "Lilla Nygatan 3 B").
_NOT_STREET = (
    r"(?:sida|sid|bilaga|version|rad|punkt|kapitel|avsnitt|paragraf|ärende|dnr|nr|nummer|kontor|våning|"
    r"plan|rum|tel|telefon|fax|org|organisationsnummer|vecka|år|steg|fråga|del|bild|figur|tabell)\b"
)
_ADDRESS_BLOCK = re.compile(
    r"(?m)^[ \t]*(?P<street>(?!(?i:" + _NOT_STREET + r"))[A-ZÅÄÖ][\wåäöé.\-]{2,}(?:[ \t]+[\wåäöé.\-]+){0,3}"
    r"[ \t]+\d{1,4}(?:[ \t]?[A-Z]|[a-z])?(?:[ \t]*,?[ \t]*(?:lgh|lägenhet)\.?[ \t]*\d{4})?)[ \t]*\n"
    r"(?=[ \t]*\d{3}[ \t]?\d{2}[ \t]+[A-ZÅÄÖ])"
)


# Diarie-/ärendenummer
# 1. Efter en etikett: "Dnr: KS 2021/123", "Ärendenummer 1234567890", "Vår beteckning\nSN-2020-45"
_CASE_LABEL = re.compile(
    r"(?i:\b(?:dnr|diarienr|diarienummer|diarie[ \t]+nr|ärendenr|ärendenummer|ärende[ \t]*nr|ärende-?id|"
    r"målnr|målnummer|mål[ \t]+nr|(?:vår|er|ert|ange)[ \t]+(?:beteckning|referens|ärendenummer|diarienummer)|"
    r"referensnummer|ref\.?[ \t]*nr))\.?[ \t]*[:.]?[ \t]*\n?[ \t]*"
    r"(?P<id>(?:[A-ZÅÄÖ]{1,5}[ \t])?[A-ZÅÄÖ0-9][\w./\-\u2010-\u2013]*\d[\w./\-\u2010-\u2013]*)"
)
# 2. Vanliga format: "KS 2021/123", "SN-2020-456", "Dnr 2021/12" (årtal + löpnummer)
_CASE_FORMAT = re.compile(r"\b[A-ZÅÄÖ]{1,5}[ \t]?[-\u2010-\u2013]?[ \t]?(?:19|20)\d{2}[/\-\u2010-\u2013]\d{1,6}(?:[/.\-]\d{1,4})?\b")
# 3. Ett långt nummer som står ensamt på sin rad/i sin cell (löp- eller ärendenummer i formulär).
#    Börjar inte på 0 (telefonnummer); giltiga personnummer fångas ovan med högre säkerhet.
_LONE_NUMBER = re.compile(r"(?m)^[ \t]*([1-9]\d{8,11})[ \t]*$")


def _is_date(s: str) -> bool:
    m = re.fullmatch(r"((?:19|20)\d{2})[/\-\u2010-\u2013](\d{1,2})[/\-\u2010-\u2013](\d{1,2})", s)
    if not m:
        return False
    try:
        date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        return True
    except ValueError:
        return False


def find_case_numbers(text: str) -> list[Span]:
    spans: list[Span] = []
    for m in _CASE_LABEL.finditer(text):
        spans.append(Span(m.start("id"), m.end("id"), "DIARIENUMMER", 0.95, "rule"))
    for m in _CASE_FORMAT.finditer(text):
        if not _is_date(re.sub(r"^[A-ZÅÄÖ]+[ \t]?[-\u2010-\u2013]?[ \t]?", "", m.group())):
            spans.append(Span(m.start(), m.end(), "DIARIENUMMER", 0.8, "rule"))
    spans.extend(Span(m.start(1), m.end(1), "DIARIENUMMER", 0.65, "rule") for m in _LONE_NUMBER.finditer(text))
    return spans


# Bankkonto: clearingnummer (4 siffror, Swedbank 5: "8327-9") följt av kontonummer, ofta med komma,
# mellanslag eller bindestreck ("8327-9, 123 456 789-0", "3300 12 345 67", "6000-123 456 789").
# Numret får brytas över två rader i löptext; därför \s inom numret (kräver ledord eller Swedbank-form).
_CLEARING_ACCOUNT = r"\d{4}(?:-\d)?[ \t]*[,-]?\s*\d(?:[\s-]?\d){5,11}"
_ACCOUNT_LABEL = re.compile(
    r"(?i:\b(?:bank)?konto(?:t|nummer|nr|numret)?|clearing(?:nummer|nr)?)\b[^\d\n]{0,25}?"
    r"(?P<id>" + _CLEARING_ACCOUNT + r"|\d(?:[ \t-]?\d){6,14})(?!\d)"
)
_SWEDBANK_ACCOUNT = re.compile(r"(?<![\d,.])8\d{3}-\d[ \t]*,\s*\d{1,3}(?:\s\d{3}){1,3}(?:-\d)?(?!\d)")


def _plausible_account(s: str) -> bool:
    # Högst en radbrytning och inget datum inbakat ("Konto 1234\n2026-11-30" är inget kontonummer)
    return s.count("\n") <= 1 and not re.search(r"\d{4}-\d{2}-\d{2}", s)


def find_bank_accounts(text: str) -> list[Span]:
    spans = [
        Span(m.start("id"), m.end("id"), "KONTO", 0.9, "rule")
        for m in _ACCOUNT_LABEL.finditer(text)
        if _plausible_account(m.group("id"))
    ]
    spans.extend(Span(m.start(), m.end(), "KONTO", 0.85, "rule") for m in _SWEDBANK_ACCOUNT.finditer(text))
    return spans


def find_rules(text: str) -> list[Span]:
    spans = find_personnummer(text) + find_case_numbers(text) + find_bank_accounts(text)
    for cat, pattern, score in _SIMPLE:
        spans.extend(Span(m.start(), m.end(), cat, score, "rule") for m in pattern.finditer(text))
    spans.extend(
        Span(m.start("street"), m.end("street"), "ADRESS", 0.9, "rule") for m in _ADDRESS_BLOCK.finditer(text)
    )
    return spans


def find_custom_terms(text: str, terms: list[str]) -> list[Span]:
    """Egna söktermer: vanlig text (hela ord, skiftlägesokänsligt) eller /reguljärt uttryck/."""
    spans: list[Span] = []
    for p in patterns.compile_all(terms):
        spans.extend(Span(s, e, "EGEN_TERM", 1.0, "custom") for s, e in patterns.find(p, text))
    for term in terms:
        term = term.strip()
        if not term or patterns.is_pattern(term):
            continue
        pattern = re.compile(r"(?i)(?<!\w)" + re.escape(term) + r"(?!\w)")
        spans.extend(Span(m.start(), m.end(), "EGEN_TERM", 1.0, "custom") for m in pattern.finditer(text))
    return spans
