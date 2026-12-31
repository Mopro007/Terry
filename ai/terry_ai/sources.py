"""One small adapter per paper source. Each returns plain dicts in the same shape."""

import re
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta

import httpx2

from .papers import ARXIV, ARXIV_DELAY_SECONDS, ATOM

KEYWORDS = [
    "spiking neural network", "neuromorphic", "hippocampus", "hippocampal", "predictive coding", "brain-inspired",
    "synaptic plasticity", "dendritic", "brain-computer interface", "brain-machine interface", "neural decoding",
    "intracortical", "EEG", "fMRI", "connectome",
]  # fmt: skip
AI_WORDS = [
    "neural network", "deep learning", "machine learning", "artificial intelligence", "language model",
    "reinforcement learning", "transformer", "foundation model", "decoder", "brain-computer", "brain-machine",
]  # fmt: skip
AI_CATEGORIES = ["cs.AI", "cs.LG", "cs.CL", "cs.CV", "cs.RO", "cs.HC", "eess.SP"]
ARXIV_PAGE = 150
BIORXIV_MAX_PAGES = 20
HUGGINGFACE_PAGE, HUGGINGFACE_MAX_PAGES = 100, 10


def squeeze(text: str | None) -> str:
    """One line of text, without the backslashes that LaTeX puts before % and &."""
    return re.sub(r"\\([%&$#_])", r"\1", " ".join((text or "").split()))


def describe(error: Exception) -> str:
    """A short reason that never repeats the URL, which can hold an API key."""
    if isinstance(error, httpx2.HTTPStatusError):
        return f"{error.request.url.host} answered with status {error.response.status_code}"
    if isinstance(error, httpx2.HTTPError):
        return f"could not be reached ({type(error).__name__})"
    return f"unexpected answer ({type(error).__name__})"


def mentions(text: str, words: list[str]) -> bool:
    return any(re.search(rf"\b{re.escape(w)}", text, re.IGNORECASE) for w in words)


def parse_arxiv_feed(xml: str) -> list[dict]:
    papers = []
    for entry in ET.fromstring(xml).findall("a:entry", ATOM):
        versioned = entry.findtext("a:id", "", ATOM).split("/abs/")[-1]
        arxiv_id = re.sub(r"v\d+$", "", versioned)
        papers.append(
            {
                "source": "arxiv",
                "arxivId": arxiv_id,
                "title": squeeze(entry.findtext("a:title", "", ATOM)),
                "authors": [squeeze(a.text) for a in entry.findall("a:author/a:name", ATOM)][:30],
                "abstract": squeeze(entry.findtext("a:summary", "", ATOM)),
                "url": f"https://arxiv.org/abs/{arxiv_id}",
                "publishedAt": entry.findtext("a:published", "", ATOM),
                "nicheMatch": True,
            }
        )
    return papers


def arxiv(client: httpx2.Client, days: int, keywords: list[str]) -> list[dict]:
    now = datetime.now(UTC)
    window = f"submittedDate:[{now - timedelta(days=days):%Y%m%d%H%M} TO {now:%Y%m%d%H%M}]"
    phrases = " OR ".join(f'abs:"{k.replace(chr(34), "")}"' for k in keywords)
    categories = " OR ".join(f"cat:{c}" for c in AI_CATEGORIES)
    searches = ["cat:q-bio.NC", "cat:cs.NE"] + ([f"({categories}) AND ({phrases})"] if phrases else [])
    papers: dict[str, dict] = {}
    for i, search in enumerate(searches):
        if i:
            time.sleep(ARXIV_DELAY_SECONDS)
        response = client.get(
            f"{ARXIV}/api/query",
            params={
                "search_query": f"({search}) AND {window}",
                "sortBy": "submittedDate",
                "sortOrder": "descending",
                "max_results": ARXIV_PAGE,
            },
        )
        response.raise_for_status()
        papers |= {p["arxivId"]: p for p in parse_arxiv_feed(response.text)}
    return list(papers.values())


def huggingface_day(client: httpx2.Client, day: str) -> list[dict]:
    items = []
    for page in range(HUGGINGFACE_MAX_PAGES):
        response = client.get(
            "https://huggingface.co/api/daily_papers", params={"date": day, "limit": HUGGINGFACE_PAGE, "p": page}
        )
        response.raise_for_status()
        items += response.json()
        if len(response.json()) < HUGGINGFACE_PAGE:
            break
    return items


def huggingface(client: httpx2.Client, days: int, keywords: list[str]) -> list[dict]:
    """Every daily paper of the last days. Those outside the niche only lend their upvotes to papers found elsewhere."""
    papers = {}
    now = datetime.now(UTC)
    # Day by day, because Hugging Face numbers its weeks differently and has no week 53.
    for ago in range(days):
        for item in huggingface_day(client, f"{now - timedelta(days=ago):%Y-%m-%d}"):
            paper = item.get("paper", {})
            title, abstract = squeeze(paper.get("title")), squeeze(paper.get("summary"))
            if not paper.get("id") or not abstract:
                continue
            papers[paper["id"]] = {
                "source": "huggingface",
                "arxivId": paper["id"],
                "title": title,
                "authors": [a.get("name", "") for a in paper.get("authors", [])][:30],
                "abstract": abstract,
                "url": f"https://arxiv.org/abs/{paper['id']}",
                "publishedAt": paper.get("publishedAt"),
                "upvotes": paper.get("upvotes") or 0,
                "stars": paper.get("githubStars") or 0,
                "nicheMatch": mentions(f"{title} {abstract}", keywords),
            }
    return list(papers.values())


def biorxiv(client: httpx2.Client, days: int, keywords: list[str]) -> list[dict]:
    now = datetime.now(UTC)
    window = f"{now - timedelta(days=days):%Y-%m-%d}/{now:%Y-%m-%d}"
    papers: dict[str, dict] = {}
    cursor = 0
    for _ in range(BIORXIV_MAX_PAGES):
        response = client.get(
            f"https://api.biorxiv.org/details/biorxiv/{window}/{cursor}/json", params={"category": "neuroscience"}
        )
        response.raise_for_status()
        page = response.json()
        items = page.get("collection", [])
        for item in items:
            title, abstract = squeeze(item.get("title")), squeeze(item.get("abstract"))
            if item.get("doi") and mentions(f"{title} {abstract}", AI_WORDS):
                papers[item["doi"]] = {
                    "source": "biorxiv",
                    "doi": item["doi"].lower(),
                    "title": title,
                    "authors": [a.strip() for a in item.get("authors", "").split(";") if a.strip()][:30],
                    "abstract": abstract,
                    "url": f"https://www.biorxiv.org/content/{item['doi']}",
                    "publishedAt": item.get("date"),
                    "license": item.get("license"),
                    "nicheMatch": True,
                }
        cursor += len(items)
        total = int((page.get("messages") or [{}])[0].get("total") or 0)
        if not items or cursor >= total:
            break
    return list(papers.values())


SOURCES = {"arxiv": arxiv, "huggingface": huggingface, "biorxiv": biorxiv}


def new_client() -> httpx2.Client:
    return httpx2.Client(timeout=45, follow_redirects=True, headers={"User-Agent": "terry-ai/1.0"})


def fetch(source: str, days: int, keywords: list[str]) -> list[dict]:
    with new_client() as client:
        return SOURCES[source](client, days, keywords or KEYWORDS)


def hacker_news(client: httpx2.Client, paper: dict) -> int:
    """Points plus comments of stories that link to the paper."""
    needle = paper.get("arxivId") or paper.get("doi")
    response = client.get(
        "https://hn.algolia.com/api/v1/search",
        params={"query": needle, "tags": "story", "restrictSearchableAttributes": "url"},
    )
    response.raise_for_status()
    return sum(
        (hit.get("points") or 0) + (hit.get("num_comments") or 0)
        for hit in response.json().get("hits", [])
        if needle in (hit.get("url") or "")
    )


def citations(client: httpx2.Client, paper: dict, api_key: str) -> int | None:
    doi = paper.get("doi") or f"10.48550/arxiv.{paper['arxivId']}"
    response = client.get(
        f"https://api.openalex.org/works/doi:{doi}", params={"select": "cited_by_count", "api_key": api_key}
    )
    if response.status_code == 404:
        return None  # new papers take a while to appear
    response.raise_for_status()
    return response.json().get("cited_by_count")
