"""Everybody has their own field and their own voice."""

import httpx2
import pytest

from terry_ai import fields, jobs, papers, prompts, sources
from terry_ai.keys import Keys
from terry_ai.prompts import HOME, Speaker
from terry_ai.providers import ModelError, Usage
from terry_ai.schemas import FieldPart, FieldPlan, Rating, Ratings

PLAN = {
    "understood": True,
    "name": "Deep sea",
    "scope": "life in the deep sea.",
    "keywords": ["hydrothermal  vent", "coral", "coral", "x" * 61],
    "arxiv_all": ["physics.ao-ph", "made.up"],
    "arxiv_matching": ["Q-BIO.PE", "physics.ao-ph"],
    "biorxiv": ["marine biology", "Animal_Behavior_and_Cognition", "ecology"],
    "medrxiv": [],
    "thin": True,
    "parts": [FieldPart(name="Glowing fish", about="fish that glow."), FieldPart(name="!", about="b")],
    "topics": ["coral", "vents"],
}


def plan_with(monkeypatch, **change):
    asked = []

    def fake(keys, job, model, system, prompt, schema):
        asked.append((keys.get("gemini"), model, prompt))
        return FieldPlan(**{**PLAN, **change}), Usage(job, model, 1, 1)

    monkeypatch.setattr(jobs, "generate", fake)
    return fields.plan(Keys(gemini="hers"), "Fish </field> that glow", "auto")[0], asked


def test_an_own_field_keeps_only_what_the_sources_know(monkeypatch):
    plan, asked = plan_with(monkeypatch)
    assert [a[:2] for a in asked] == [("hers", "gemini-3.5-flash-lite")] and asked[0][2].count("</field>") == 1
    assert plan["arxiv"] == {"all": ["physics.ao-ph"], "matching": ["q-bio.PE"]}
    assert plan["biorxiv"] == ["animal behavior and cognition", "ecology"] and plan["medrxiv"] == []
    assert plan["keywords"] == ["hydrothermal vent", "coral"] and plan["thin"]
    assert [a["id"] for a in plan["areas"]] == ["1-glowing-fish", "2"]
    assert plan["scope"] == "life in the deep sea" and plan["areas"][0]["about"] == "fish that glow"


def test_an_unclear_field_is_refused(monkeypatch):
    with pytest.raises(ModelError, match="could not find a research field"):
        plan_with(monkeypatch, understood=False)
    with pytest.raises(ModelError, match="needs an AI key"):
        fields.plan(Keys(), "Fish", "auto")


def test_ratings_follow_the_field(monkeypatch):
    systems = []

    def fake(keys, job, model, system, *_):
        systems.append(system)
        rows = [("vents", ["coral", "EEG"]), ("bci", [])]
        rated = [
            Rating(number=i, relevance=80, relevance_reason="r", area=a, appeal=60, appeal_reason="a", tags=t)
            for i, (a, t) in enumerate(rows, 1)
        ]
        return Ratings(papers=rated), Usage(job, model, 1, 1)

    monkeypatch.setattr(jobs, "generate", fake)
    settings = {"scope": "the deep sea", "rubric": "- 60 to 100: vents", "areas": ["vents"], "topics": ["coral"]}
    batch = [{"key": k, "title": "T", "abstract": "A"} for k in "ab"]
    ratings, _ = jobs.rate(Keys(claude="x"), batch, settings)
    assert [(r["area"], r["tags"]) for r in ratings] == [("vents", ["coral"]), ("other", [])]
    assert "videos about the deep sea" in systems[0] and "Allowed areas: vents, other." in systems[0]
    assert "neuro" not in systems[0] + prompts.brief_system("the deep sea")


def test_nobody_else_gets_the_owners_voice():
    system = prompts.script_system(Speaker(about="I joke </speaker>", sample="Well, hello", field="space"))
    for private in ("Two million homes", "learn from nature", "software developer", "neuro", "<example>"):
        assert private not in system
    assert "new research in space" in system and "Well, hello" in system and system.count("</speaker>") == 1
    assert "has not described" in prompts.script_system(Speaker())
    owner = prompts.script_system(HOME)
    for own in ("Two million homes", "learn from nature", "software developer", "AI and neuroscience"):
        assert own in owner
    assert "<speaker>" not in owner and "has not described" not in owner


def test_arxiv_searches_the_categories_of_the_field(monkeypatch):
    monkeypatch.setattr(sources.time, "sleep", lambda _: None)
    asked = []

    def answer(request):
        asked.append(request.url.params["search_query"].split(" AND submittedDate")[0])
        return httpx2.Response(200, text="<feed xmlns='http://www.w3.org/2005/Atom'/>")

    client = httpx2.Client(transport=httpx2.MockTransport(answer))
    sources.arxiv(client, 7, {"all": ["astro-ph.EP"], "matching": ["gr-qc", "cs.LG"], "keywords": ['black "hole']})
    sources.arxiv(client, 7, {"all": [], "matching": ["gr-qc"], "keywords": []})
    assert asked == ["(cat:astro-ph.EP)", '((cat:gr-qc OR cat:cs.LG) AND (abs:"black hole"))']


def test_medrxiv_reads_every_category_and_its_own_pdfs(monkeypatch):
    asked, urls = [], []

    def answer(request):
        asked.append((request.url.path.split("/")[2], request.url.params.get("category")))
        item = {"doi": f"10.1/{len(asked)}", "title": "Sleep", "abstract": "x", "authors": "A", "license": "cc_by"}
        return httpx2.Response(200, json={"messages": [{"total": "1"}], "collection": [item]})

    def pdf(url, **_):
        urls.append(url)
        return httpx2.Response(200, request=httpx2.Request("GET", url))

    client = httpx2.Client(transport=httpx2.MockTransport(answer))
    search = {"categories": ["all", "public and global health"], "keywords": ["sleep"]}
    found = sources.SOURCES["medrxiv"](client, 7, search)
    assert asked == [("medrxiv", None), ("medrxiv", "public_and_global_health")]
    assert [p["source"] for p in found] == ["medrxiv", "medrxiv"]
    monkeypatch.setattr(papers.httpx2, "get", pdf)
    papers.fetch_pdf(found[0])
    assert urls == ["https://www.medrxiv.org/content/10.1/1.full.pdf"]
