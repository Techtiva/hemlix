"""Hjälpfunktioner för att normalisera PDF:er och extrahera ord med koordinater."""
from __future__ import annotations

from dataclasses import dataclass, field

import pymupdf


class PdfError(ValueError):
    pass


def open_pdf(data: bytes) -> pymupdf.Document:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:  # noqa: BLE001
        raise PdfError("Filen kunde inte läsas som PDF") from exc
    if doc.needs_pass:
        raise PdfError("PDF:en är lösenordsskyddad")
    if doc.page_count == 0:
        raise PdfError("PDF:en saknar sidor")
    return doc


def normalize(data: bytes) -> bytes:
    """Tar bort sidrotation och beskärning så att PyMuPDF och pdf.js
    använder exakt samma koordinatsystem (punkter, origo uppe till vänster)."""
    doc = open_pdf(data)
    for page in doc:
        if page.rotation:
            page.remove_rotation()
        if page.cropbox != page.mediabox:
            page.set_mediabox(page.cropbox)
    out = doc.tobytes(garbage=3, deflate=True)
    doc.close()
    return out


@dataclass
class Word:
    id: str
    page: int
    text: str
    bbox: tuple[float, float, float, float]
    start: int = 0  # teckenoffset i sidans text
    end: int = 0


@dataclass
class PageText:
    index: int
    width: float
    height: float
    words: list[Word] = field(default_factory=list)
    text: str = ""
    # Teckenpositioner för separatorer mellan olika layoutblock (används som meningsgränser för NER)
    block_breaks: list[int] = field(default_factory=list)


def extract(doc: pymupdf.Document) -> list[PageText]:
    pages: list[PageText] = []
    for pno, page in enumerate(doc):
        pt = PageText(index=pno, width=page.rect.width, height=page.rect.height)
        raw = page.get_text("words", sort=True)
        parts: list[str] = []
        pos = 0
        prev_key: tuple[int, int] | None = None
        for i, (x0, y0, x1, y1, txt, block, line, _wno) in enumerate(raw):
            key = (block, line)
            if prev_key is not None:
                sep = " " if key == prev_key else "\n"
                if key[0] != prev_key[0]:
                    pt.block_breaks.append(pos)
                parts.append(sep)
                pos += 1
            prev_key = key
            w = Word(
                id=f"{pno}-{i}",
                page=pno,
                text=txt,
                bbox=(round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)),
                start=pos,
                end=pos + len(txt),
            )
            parts.append(txt)
            pos += len(txt)
            pt.words.append(w)
        pt.text = "".join(parts)
        pages.append(pt)
    return pages


def words_in_span(page: PageText, start: int, end: int) -> list[Word]:
    return [w for w in page.words if w.start < end and w.end > start]
