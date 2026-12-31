"""A picture of a paper's first page, and where its title and abstract are on it. No AI is involved."""

import base64
import io
import unicodedata
from difflib import SequenceMatcher
from threading import Lock

import pypdfium2
from pypdfium2 import raw

from .papers import PaperError, fetch_pdf

WIDTH = 1700  # pixels, enough for a full HD video that zooms in
MOST_CHARS = 12_000  # a first page has less; more only makes the search slow
SHORTEST_BLOCK = 8  # letters in a row that count as a match
_pdfium = Lock()  # PDFium is not safe to use from two threads

Box = list[float]  # x, y, width, height as shares of the page, from the top left


def first_page(saved: dict) -> dict:
    data = fetch_pdf(saved)
    if data is None:
        raise PaperError("There is no PDF of this paper that Terry may use.")
    return read(data, saved["title"], saved["abstract"])


def read(data: bytes, title: str, abstract: str) -> dict:
    with _pdfium:
        try:
            pdf = pypdfium2.PdfDocument(data)
        except pypdfium2.PdfiumError as error:
            raise PaperError(f"The PDF cannot be read: {error}") from error
        try:
            page = pdf[0]
            wide, high = page.get_size()
            left, bottom, right, top = page.get_cropbox()
            if abs(right - left - wide) > 1 or abs(top - bottom - high) > 1:
                left = bottom = 0  # PDFium answers with US Letter when the page takes its size from the document
            if page.get_rotation():
                raise PaperError("The first page is turned.")
            image = page.render(scale=WIDTH / wide).to_pil().convert("RGB")
            letters, places = _letters(page.get_textpage())
        finally:
            pdf.close()

    def lines(wanted: str, share: float) -> list[Box]:
        boxes = [places[i] for i in find(letters, plain(wanted), share)]
        return [
            [(x1 - left) / wide, (bottom + high - y2) / high, (x2 - x1) / wide, (y2 - y1) / high]
            for x1, y1, x2, y2 in into_lines(boxes)
        ]

    out = io.BytesIO()
    image.save(out, "JPEG", quality=78)
    return {
        "image": "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode(),
        "width": image.width,
        "height": image.height,
        "title": lines(title, 0.7),
        # A long abstract can go on to the next page.
        "abstract": lines(abstract, 0.4),
    }


def plain(text: str) -> str:
    """Only letters and digits, so line breaks, hyphens and accents make no difference."""
    return "".join(c for c in unicodedata.normalize("NFKD", text).lower() if c.isalnum())


def _letters(page) -> tuple[str, list[tuple[float, float, float, float]]]:
    letters, places = [], []
    for i in range(min(MOST_CHARS, page.count_chars())):
        code = raw.FPDFText_GetUnicode(page, i)
        for letter in plain(chr(code)) if 0 < code < 0x110000 else "":
            letters.append(letter)
            places.append(page.get_charbox(i, loose=True))
    return "".join(letters), places


def find(page: str, wanted: str, share: float) -> list[int]:
    """Where the letters of `wanted` are in `page`. Empty when less than `share` of them is there."""
    if not wanted:
        return []
    at = page.find(wanted)
    if at >= 0:
        return list(range(at, at + len(wanted)))
    # The words on the page can differ a little from the ones the source sent, for example in formulas.
    blocks = SequenceMatcher(None, page, wanted, autojunk=False).get_matching_blocks()
    found = [i for block in blocks if block.size >= SHORTEST_BLOCK for i in range(block.a, block.a + block.size)]
    return found if len(found) >= share * len(wanted) else []


def into_lines(boxes: list[tuple[float, float, float, float]]) -> list[tuple[float, float, float, float]]:
    out: list[list[float]] = []
    for x1, y1, x2, y2 in boxes:
        if x2 <= x1 or y2 <= y1:
            continue
        last = out[-1] if out else None
        middle = (y1 + y2) / 2
        if last and last[1] < middle < last[3] and x1 >= last[0]:
            last[:] = [last[0], min(last[1], y1), max(last[2], x2), max(last[3], y2)]
        else:
            out.append([x1, y1, x2, y2])
    return [tuple(line) for line in out]
