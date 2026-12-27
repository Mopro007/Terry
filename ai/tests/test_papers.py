import pytest
from fpdf import FPDF

from terry_ai.papers import PaperError, parse_arxiv_id, parse_metadata, read_pdf


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("2401.01234", "2401.01234"),
        ("arXiv:2401.01234v2", "2401.01234v2"),
        ("https://arxiv.org/abs/2401.01234", "2401.01234"),
        ("https://www.arxiv.org/pdf/2401.01234v1.pdf", "2401.01234v1"),
        ("q-bio/0601001", "q-bio/0601001"),
    ],
)
def test_arxiv_ids(value, expected):
    assert parse_arxiv_id(value) == expected


@pytest.mark.parametrize("value", ["hello", "https://example.com/2401.01234", "2401.01234&x=1"])
def test_bad_arxiv_ids(value):
    with pytest.raises(PaperError):
        parse_arxiv_id(value)


def test_metadata():
    xml = """<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2401.01234v1</id>
    <title>Spikes
      save energy</title><summary> We study. </summary><author><name>A. Author</name></author></entry></feed>"""
    assert parse_metadata(xml, "2401.01234") == ("Spikes save energy", ["A. Author"], "We study.")


def test_unknown_paper():
    with pytest.raises(PaperError, match="no paper"):
        parse_metadata('<feed xmlns="http://www.w3.org/2005/Atom"/>', "2401.01234")


def test_read_pdf(tmp_path):
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", size=11)
    pdf.multi_cell(0, 6, "Neurons send short spikes and stay quiet otherwise. " * 40)
    path = tmp_path / "spikes.pdf"
    pdf.output(str(path))
    assert "short spikes" in read_pdf(path).text

    (tmp_path / "bad.pdf").write_bytes(b"not a pdf")
    with pytest.raises(PaperError):
        read_pdf(tmp_path / "bad.pdf")
