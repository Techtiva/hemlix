"""Inbränning av maskering: texten under rutorna tas bort ur PDF:en, inte bara täcks över.

Viktigt: sidinnehåll utanför maskeringsrutorna ska lämnas orört. Vi använder därför INTE
PyMuPDF:s scrub(hidden_text=True) eller clean_pages/clean=True. Exempelvis Chrome skriver
fonter som inte får bäddas in som vektorbanor med en osynlig textrad ovanpå; "dold text"-
rensningen tolkar den raden som dold och raderar då även de synliga glyferna.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

import pymupdf

from .pdftext import PdfError, open_pdf


@dataclass
class Box:
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    kind: str = "area"  # "word": ruta runt ett ord, "area": fri yta som användaren ritat

    @property
    def rect(self) -> pymupdf.Rect:
        return pymupdf.Rect(self.x0, self.y0, self.x1, self.y1)


class VerificationError(RuntimeError):
    pass


def _fit_word_box(b: Box, words: list[tuple]) -> Box:
    """Ordrutor (från textlagrets bbox) är högre än glyferna och går ofta in någon punkt i raden
    över/under. PyMuPDF tar bort varje tecken vars ruta berör maskeringen – då försvinner synlig text
    på grannraden utan att täckas. Klipp därför ordrutor mot ord på andra rader."""
    if b.kind != "word":
        return b
    y0, y1 = b.y0, b.y1
    for wx0, wy0, wx1, wy1, *_ in words:
        if wx1 <= b.x0 or wx0 >= b.x1 or wy1 <= y0 or wy0 >= y1:
            continue
        cy = (wy0 + wy1) / 2
        if b.y0 <= cy <= b.y1:
            continue  # samma rad (ordet självt eller granne på raden)
        if cy > b.y1:
            y1 = min(y1, wy0 - 0.05)
        else:
            y0 = max(y0, wy1 + 0.05)
    if y1 - y0 < 0.5 * (b.y1 - b.y0):
        return b  # orimlig klippning – behåll rutan, verifieringen fångar eventuella skador
    return Box(b.page, b.x0, y0, b.x1, y1, b.kind)


def _touched_words(page: pymupdf.Page, boxes: list[Box], margin: float = 1.0) -> list[tuple[pymupdf.Rect, str]]:
    """Ord som berör en ritad yta. En yta som bara täcker en del av ett ord lämnar kvar resten av
    ordet (t.ex. "tidsb" av "tidsbegränsad") – sådana rester är väntade, inte fel. Gäller bara
    ritade ytor: ordrutor ska aldrig dela ord."""
    rects = [pymupdf.Rect(b.x0 - margin, b.y0 - margin, b.x1 + margin, b.y1 + margin) for b in boxes if b.kind == "area"]
    out = []
    for x0, y0, x1, y1, txt, *_ in page.get_text("words"):
        r = pymupdf.Rect(x0, y0, x1, y1)
        if any(r.intersects(br) for br in rects):
            out.append((r, txt))
    return out


def _is_fragment(rect: pymupdf.Rect, text: str, touched: list[tuple[pymupdf.Rect, str]], tol: float = 1.0) -> bool:
    """Är ordet en kvarvarande del av ett ord som delvis maskerades?"""
    for r, orig in touched:
        if text in orig and r.x0 - tol <= rect.x0 and rect.x1 <= r.x1 + tol and r.y0 - tol <= rect.y0 and rect.y1 <= r.y1 + tol:
            return True
    return False


def _words_outside(page: pymupdf.Page, boxes: list[Box], margin: float = 1.0) -> Counter[str]:
    """Ord som inte berör någon maskeringsruta (med marginal) – ska vara oförändrade efter maskering."""
    rects = [pymupdf.Rect(b.x0 - margin, b.y0 - margin, b.x1 + margin, b.y1 + margin) for b in boxes]
    out: Counter[str] = Counter()
    for x0, y0, x1, y1, txt, *_ in page.get_text("words"):
        r = pymupdf.Rect(x0, y0, x1, y1)
        if not any(r.intersects(br) for br in rects):
            out[txt] += 1
    return out


def redact(data: bytes, boxes: list[Box]) -> bytes:
    doc = open_pdf(data)
    by_page: dict[int, list[Box]] = {}
    for b in boxes:
        if b.page < 0 or b.page >= doc.page_count:
            raise PdfError(f"Ogiltigt sidnummer {b.page}")
        by_page.setdefault(b.page, []).append(b)
    for pno, page_boxes in by_page.items():
        words = doc[pno].get_text("words")
        by_page[pno] = [_fit_word_box(b, words) for b in page_boxes]

    # Ögonblicksbild av texten utanför maskeringarna, för integritetskontrollen
    before = {pno: _words_outside(doc[pno], by_page.get(pno, [])) for pno in range(doc.page_count)}
    touched = {pno: _touched_words(doc[pno], page_boxes) for pno, page_boxes in by_page.items()}

    for pno, page_boxes in by_page.items():
        page = doc[pno]
        for b in page_boxes:
            page.add_redact_annot(b.rect, fill=(0, 0, 0))
        page.apply_redactions(
            images=pymupdf.PDF_REDACT_IMAGE_PIXELS,
            graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED,
            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
        )

    # Rensa sådant som kan läcka information utanför sidinnehållet – utan att röra innehållsströmmarna.
    doc.scrub(
        attached_files=True,
        clean_pages=False,
        embedded_files=True,
        hidden_text=False,
        javascript=True,
        metadata=True,
        redactions=False,
        remove_links=True,
        reset_fields=True,
        reset_responses=True,
        thumbnails=True,
        xml_metadata=True,
    )
    for page in doc:
        for annot in list(page.annots() or []):
            page.delete_annot(annot)
    doc.set_metadata({})

    out = doc.tobytes(garbage=4, deflate=True)
    doc.close()
    _verify(out, by_page, before, touched)
    return out


def _verify(
    data: bytes,
    by_page: dict[int, list[Box]],
    before: dict[int, Counter[str]],
    touched: dict[int, list[tuple[pymupdf.Rect, str]]],
) -> None:
    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        # 1. Ingen text får finnas kvar under en maskering.
        for pno, page_boxes in by_page.items():
            for x0, y0, x1, y1, *_ in doc[pno].get_text("words"):
                cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
                for b in page_boxes:
                    if b.x0 <= cx <= b.x1 and b.y0 <= cy <= b.y1:
                        raise VerificationError(f"Text finns kvar under maskering på sida {pno + 1}")
        # 2. Text utanför maskeringarna ska vara oförändrad (skydd mot att dokumentet förstörs).
        for pno, expected in before.items():
            actual = _words_outside(doc[pno], by_page.get(pno, []))
            if actual == expected:
                continue
            lost = expected - actual
            added = actual - expected
            if added:
                # Rester av delvis maskerade ord är tillåtna; allt annat nytt är ett fel.
                rects = [
                    pymupdf.Rect(b.x0 - 1, b.y0 - 1, b.x1 + 1, b.y1 + 1) for b in by_page.get(pno, [])
                ]
                for x0, y0, x1, y1, txt, *_ in doc[pno].get_text("words"):
                    r = pymupdf.Rect(x0, y0, x1, y1)
                    if added[txt] > 0 and not any(r.intersects(br) for br in rects) and _is_fragment(r, txt, touched.get(pno, [])):
                        added[txt] -= 1
                added = +added
            if lost or added:
                detail = ", ".join(
                    part for part in (
                        f"{sum(lost.values())} ord saknas" if lost else "",
                        f"{sum(added.values())} oväntade ord" if added else "",
                    ) if part
                )
                raise VerificationError(
                    f"Maskeringen påverkade text utanför markeringarna på sida {pno + 1} ({detail}) – avbryter"
                )
    finally:
        doc.close()
