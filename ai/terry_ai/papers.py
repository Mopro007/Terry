"""Fetch a paper from arXiv, or read one from a local PDF."""

import io
import logging
import re
import time
import xml.etree.ElementTree as ET
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path

import httpx2
from pypdf import PdfReader
from pypdf.errors import PyPdfError

log = logging.getLogger(__name__)

# arXiv asks automated clients to use this host, one request every 3 seconds.
ARXIV = "https://export.arxiv.org"
ARXIV_DELAY_SECONDS = 3
ATOM = {"a": "http://www.w3.org/2005/Atom"}
ARXIV_ID = re.compile(r"(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?/\d{7})(v\d+)?")
MIN_TEXT_CHARS = 1_000


class PaperError(Exception):
    """The paper cannot be used. The message is meant for the user."""


@dataclass
class Paper:
    id: str
    title: str
    authors: list[str]
    abstract: str
    text: str
    url: str
    full_text: bool = True


def parse_arxiv_id(value: str) -> str:
    """Accept an ID, "arXiv:ID", or an arxiv.org abs, pdf or html link."""
    cleaned = re.sub(r"^(https?://)?((www|export)\.)?arxiv\.org/(abs|pdf|html)/", "", value.strip())
    cleaned = re.sub(r"^arxiv:", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\.pdf$", "", cleaned)
    if not ARXIV_ID.fullmatch(cleaned):
        raise PaperError(f"'{value}' is not an arXiv ID or link. Example: 2401.01234")
    return cleaned


def parse_metadata(xml: str, arxiv_id: str) -> tuple[str, list[str], str]:
    entry = ET.fromstring(xml).find("a:entry", ATOM)
    # Unknown IDs give either no entry or an entry that describes the error.
    if entry is None or "api/errors" in entry.findtext("a:id", "", ATOM):
        raise PaperError(f"arXiv has no paper with ID {arxiv_id}.")

    def clean(text: str) -> str:
        return " ".join(text.split())

    return (
        clean(entry.findtext("a:title", "", ATOM)),
        [clean(name.text or "") for name in entry.findall("a:author/a:name", ATOM)],
        clean(entry.findtext("a:summary", "", ATOM)),
    )


def pdf_text(data: bytes) -> str:
    try:
        text = "\n".join(page.extract_text() for page in PdfReader(io.BytesIO(data)).pages)
    except PyPdfError as error:
        raise PaperError(f"The PDF cannot be read: {error}") from error
    if len(text.strip()) < MIN_TEXT_CHARS:
        raise PaperError("The PDF has almost no readable text. It may be a scan.")
    return text


def fetch_arxiv(value: str) -> Paper:
    arxiv_id = parse_arxiv_id(value)
    try:
        with httpx2.Client(timeout=60, follow_redirects=True) as client:
            meta = client.get(f"{ARXIV}/api/query", params={"id_list": arxiv_id})
            meta.raise_for_status()
            title, authors, abstract = parse_metadata(meta.text, arxiv_id)
            time.sleep(ARXIV_DELAY_SECONDS)
            pdf = client.get(f"{ARXIV}/pdf/{arxiv_id}")
            pdf.raise_for_status()
    except httpx2.HTTPError as error:
        raise PaperError(f"arXiv could not be reached: {error}") from error
    return Paper(arxiv_id, title, authors, abstract, pdf_text(pdf.content), f"https://arxiv.org/abs/{arxiv_id}")


OPEN_LICENSES = ("cc_by", "cc0", "cc-by", "cc-0")
_cache: OrderedDict[str, Paper] = OrderedDict()
CACHE_SIZE = 6  # the paper chat asks for the same paper many times; free servers have little memory


def fetch_pdf(saved: dict) -> bytes | None:
    """The PDF of a paper Terry has saved. None when there is none that Terry may use."""
    if saved.get("arxivId"):
        url = f"{ARXIV}/pdf/{parse_arxiv_id(saved['arxivId'])}"
    elif saved.get("source") in ("biorxiv", "medrxiv") and (saved.get("license") or "").lower().startswith(
        OPEN_LICENSES
    ):
        url = f"https://www.{saved['source']}.org/content/{saved['doi']}.full.pdf"
    else:
        return None
    try:
        response = httpx2.get(url, timeout=60, follow_redirects=True)
        response.raise_for_status()
    except httpx2.HTTPError as error:
        raise PaperError(f"The PDF could not be loaded: {error}") from error
    return response.content


def load(saved: dict) -> Paper:
    """Get the text of a paper Terry has saved. Falls back to the abstract, and says so."""
    key = saved.get("arxivId") or saved.get("doi") or saved["title"]
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    paper = Paper(
        key, saved["title"], saved.get("authors", []), saved["abstract"], saved["abstract"], saved.get("url", ""), False
    )
    try:
        data = fetch_pdf(saved)
        if data:
            paper.text, paper.full_text = pdf_text(data), True
    except PaperError as error:
        log.warning("No full text for %s: %s", key, error)
        return paper  # not cached, so the next call tries again
    _cache[key] = paper
    while len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)
    return paper


def read_pdf(path: Path) -> Paper:
    try:
        text = pdf_text(path.read_bytes())
    except OSError as error:
        raise PaperError(f"Cannot open {path}: {error.strerror}") from error
    # A bare PDF has no reliable metadata, so the first page stands in for the abstract.
    return Paper(path.stem, path.stem, [], text[:3_000], text, str(path))
