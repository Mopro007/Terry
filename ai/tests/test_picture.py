"""The picture of a paper's first page: finding the title and the abstract on it."""

import pytest
from fastapi.testclient import TestClient
from fpdf import FPDF

from terry_ai import picture
from terry_ai.papers import PaperError
from terry_ai.server import app

AUTH = {"Authorization": "Bearer local-development-only"}
TITLE = "Neurons Send Short Spikes and Save Energy in Large Networks"
ABSTRACT = "We study how neurons save energy. They send short spikes and stay quiet otherwise. " * 4


def pdf(title=TITLE, abstract=ABSTRACT) -> bytes:
    page = FPDF()
    page.add_page()
    page.set_font("Helvetica", size=30)
    page.multi_cell(0, 14, title, new_x="LMARGIN", new_y="NEXT")
    page.set_font("Helvetica", size=11)
    page.multi_cell(0, 6, "A. Author, Some University\n\nAbstract\n" + abstract + "\n\n1 Introduction\nOther text.")
    return bytes(page.output())


def test_finds_the_title_and_the_abstract():
    out = picture.read(pdf(), TITLE.lower(), ABSTRACT)
    assert out["image"].startswith("data:image/jpeg;base64,") and out["width"] == picture.WIDTH
    assert len(out["title"]) == 2 and len(out["abstract"]) >= 3
    assert out["title"][0][1] < out["title"][1][1] < out["abstract"][0][1]
    for x, y, w, h in out["title"] + out["abstract"]:
        assert 0 <= x < x + w <= 1 and 0 <= y < y + h <= 1


def test_the_words_may_differ_a_little():
    out = picture.read(pdf(), TITLE, ABSTRACT.replace("save energy", "$E$ save energy", 1))
    assert len(out["abstract"]) >= 3


def test_marks_nothing_when_the_text_is_not_there():
    out = picture.read(pdf(), "A completely different paper about fish", "Fish swim in the sea because they like it.")
    assert out["title"] == [] and out["abstract"] == []


def test_a_broken_file():
    with pytest.raises(PaperError):
        picture.read(b"not a pdf", TITLE, ABSTRACT)


def test_the_request(monkeypatch):
    monkeypatch.setattr(picture, "fetch_pdf", lambda paper: pdf() if paper.get("arxivId") else None)
    client = TestClient(app)
    paper = {"title": TITLE, "abstract": ABSTRACT}
    good = client.post("/picture", json={"paper": {**paper, "arxivId": "2401.01234"}}, headers=AUTH)
    assert good.json()["result"]["title"]
    assert client.post("/picture", json={"paper": paper}, headers=AUTH).status_code == 502
    assert client.post("/picture", json={"paper": paper}).status_code == 401
