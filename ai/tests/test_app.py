"""The service as Express sees it, in sample mode, plus the run loop and the source parsers."""

import json
from datetime import UTC, datetime

import httpx2
import pytest
from fastapi.testclient import TestClient

from terry_ai import agent, jobs, runner, sample, sources
from terry_ai.keys import OWNER, Keys
from terry_ai.papers import Paper
from terry_ai.providers import ModelError, Usage
from terry_ai.schemas import Briefs, NumberedBrief, Rating, Ratings
from terry_ai.server import app

AUTH = {"Authorization": "Bearer local-development-only"}


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for name in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENALEX_API_KEY"):
        monkeypatch.delenv(name, raising=False)


def test_secret_is_required():
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.get("/status").status_code == 401
    assert client.post("/script", json={}, headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get("/status", headers=AUTH).json() == {"claude": False, "gemini": False, "openai": False}


@pytest.mark.parametrize("paper", sample.candidates(), ids=lambda p: p["arxivId"])
def test_every_sample_script_passes_its_own_checks(paper):
    reply = (
        TestClient(app)
        .post("/script", json={"keys": {}, "paper": paper, "model": "claude-opus-5-6", "speaker": {}}, headers=AUTH)
        .json()
    )
    draft = reply["result"]
    assert draft["claims"] and all(c["problem"] is None for c in draft["claims"]), draft["claims"]
    if "script" in sample.BY_ID[paper["arxivId"]]:
        assert 130 <= draft["words"] <= 180


def test_the_chosen_structure_reaches_the_model(monkeypatch):
    systems = []

    def fake(keys, job, model, system, prompt, schema):
        assert keys.get("claude") == "hers"
        systems.append(system)
        raise ModelError("stop here")

    monkeypatch.setattr(
        jobs, "load", lambda saved: Paper(id="1", title="T", authors=[], abstract="A", text="A", url="")
    )
    monkeypatch.setattr(jobs, "generate", fake)
    body = {
        "keys": {"claude": "hers"},
        "paper": {},
        "model": "claude-opus-5-6",
        "structure": "- Begin with a joke",
        "speaker": {"about": "I whisper", "field": "ocean life"},
        "spoken": "s",
        "instruction": "i",
    }
    client = TestClient(app)
    for path in ("/script", "/rewrite"):
        assert client.post(path, json=body, headers=AUTH).status_code == 502
    assert len(systems) == 2 and all(
        "- Begin with a joke" in s and "I whisper" in s and "ocean life" in s for s in systems
    )


def test_chat_streams_lines():
    body = {
        "keys": {},
        "user": "u1",
        "paper": sample.candidates()[0],
        "model": "claude-opus-5-6",
        "messages": [{"role": "user", "content": "Why?"}],
        "speaker": {},
    }
    reply = TestClient(app).post("/chat", json=body, headers=AUTH)
    assert "sample answer" in json.loads(reply.text.splitlines()[0])["text"]


def test_run_loop_reports_results_and_errors(monkeypatch):
    tasks = [{"step": "fetch", "source": "arxiv", "keys": {}}, {"step": "nonsense", "keys": {}}, {"step": None}]
    posted = []

    def express(request):
        assert request.headers["authorization"] == AUTH["Authorization"]
        if request.method == "GET":
            return httpx2.Response(200, json=tasks.pop(0))
        posted.append((request.url.path, json.loads(request.content)))
        return httpx2.Response(200, json={})

    real = httpx2.Client
    monkeypatch.setattr(runner.httpx2, "Client", lambda **kw: real(**kw, transport=httpx2.MockTransport(express)))
    runner.work("r1", "http://web")
    assert len(posted[0][1]["result"]["papers"]) == 10
    assert posted[1][0].endswith("/steps/nonsense") and "error" in posted[1][1]


def test_ratings_are_matched_by_number_and_cleaned(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    result = Ratings(
        papers=[
            Rating(
                number=2,
                relevance=140,
                relevance_reason="r",
                area="core",
                appeal=60,
                appeal_reason="a",
                tags=["EEG", "made up"],
            )
        ]
    )
    monkeypatch.setattr(jobs, "generate", lambda *a: (result, Usage("j", "claude-haiku-5-5", 1, 1)))
    papers = [{"key": "a", "title": "A", "abstract": "x"}, {"key": "b", "title": "B", "abstract": "y"}]
    ratings, _ = jobs.rate(OWNER, papers, {"scope": "x", "rubric": "r", "areas": ["core"], "topics": ["EEG"]})
    assert ratings[0]["key"] == "a" and ratings[0]["relevance"] == 0
    assert ratings[1]["relevance"] == 100 and ratings[1]["tags"] == ["EEG"]


def test_cheap_model_falls_back(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setattr(jobs.time, "sleep", lambda _: None)
    used = []

    def fake(keys, job, model, *_):
        used.append(model)
        if model.startswith("gemini"):
            raise ModelError("limit", rate_limited=True)
        return Briefs(papers=[NumberedBrief(number=1, brief="b")]), Usage(job, model, 1, 1)

    monkeypatch.setattr(jobs, "generate", fake)
    briefs, _ = jobs.briefs(OWNER, [{"key": "a", "title": "A", "abstract": "x"}], {"scope": "x"})
    assert briefs == [{"key": "a", "brief": "b"}]
    assert used == ["gemini-3.5-flash-lite"] * 3 + ["claude-haiku-5-5"]


def client_for(routes):
    def handler(request):
        for part, data in routes.items():
            if part in str(request.url):
                return httpx2.Response(200, json=data) if not isinstance(data, int) else httpx2.Response(data)
        return httpx2.Response(500)

    return httpx2.Client(transport=httpx2.MockTransport(handler))


def test_huggingface_marks_papers_outside_the_field():
    items = [
        {"paper": {"id": "1", "title": "EEG model", "summary": "s", "upvotes": 5, "authors": [{"name": "A"}]}},
        {"paper": {"id": "2", "title": "Image model", "summary": "s", "upvotes": 9, "authors": []}},
    ]
    papers = sources.huggingface(client_for({"daily_papers": items}), 7, {"keywords": ["EEG"]})
    assert [(p["arxivId"], p["nicheMatch"], p["upvotes"]) for p in papers] == [("1", True, 5), ("2", False, 9)]


def test_biorxiv_keeps_only_papers_with_a_search_word():
    page = {
        "messages": [{"total": "2"}],
        "collection": [
            {
                "doi": "10.1/A",
                "title": "Deep learning of spikes",
                "abstract": "x",
                "authors": "A, B.; C, D.",
                "license": "cc_by",
            },
            {"doi": "10.1/B", "title": "Mouse whiskers", "abstract": "x", "authors": "E"},
        ],
    }
    search = {"categories": ["neuroscience"], "keywords": ["deep learning"]}
    papers = sources.SOURCES["biorxiv"](client_for({"details/biorxiv": page}), 7, search)
    assert [p["doi"] for p in papers] == ["10.1/a"] and papers[0]["authors"] == ["A, B.", "C, D."]


def test_hacker_news_counts_only_links_to_the_paper():
    hits = {
        "hits": [
            {"url": "https://arxiv.org/abs/2401.01234", "points": 10, "num_comments": 4},
            {"url": "https://x.y", "points": 99},
        ]
    }
    assert sources.hacker_news(client_for({"hn.algolia": hits}), {"arxivId": "2401.01234"}) == 14


def test_a_failing_source_never_shows_its_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("OPENALEX_API_KEY", "secret-key")
    monkeypatch.setattr(sources, "new_client", lambda: client_for({"hn.algolia": {"hits": []}, "openalex": 500}))
    result = jobs.signals(OWNER, [{"key": "a", "arxivId": "2401.01234"}])
    assert result["signals"][0]["hackerNews"] == 0
    assert "500" in result["errors"][0] and "secret-key" not in result["errors"][0]


def test_agent_tools(paper):
    express = client_for({"/internal/library": [{"id": "1", "title": "T"}]})
    express.base_url = "http://web"
    assert '"T"' in agent.run_tool("search_library", {"query": "eeg"}, express, "u1")[0]
    assert agent.run_tool("get_paper", {"wrong": 1}, express, "u1")[0].startswith("Error")
    assert agent.run_tool("delete_all", {}, express, "u1")[0].startswith("Error")
    _, event = agent.run_tool("propose_script_edit", {"hook": "h", "body": "b", "reason": "r"}, express, "u1")
    assert event == {"type": "proposal", "hook": "h", "body": "b", "reason": "r"}


def test_closed_license_uses_the_abstract():
    from terry_ai.papers import load

    saved = {"doi": "10.1/x", "source": "biorxiv", "license": "cc_no", "title": "T", "abstract": "The abstract."}
    loaded = load(saved)
    assert isinstance(loaded, Paper) and loaded.text == "The abstract." and not loaded.full_text


def test_huggingface_reads_every_page():
    def answer(request):
        page = int(request.url.params["p"])
        ids = range(100) if page == 0 else range(100, 103)
        paper = {"title": "Spiking neural network", "summary": "S.", "upvotes": 1}
        return httpx2.Response(200, json=[{"paper": {"id": str(i), **paper}} for i in ids])

    client = httpx2.Client(transport=httpx2.MockTransport(answer))
    assert len(sources.huggingface(client, 1, {"keywords": ["spiking"]})) == 103


def test_a_request_must_say_whose_keys_pay():
    client = TestClient(app)
    body = {"paper": sample.candidates()[0], "model": "claude-opus-5-6"}
    assert client.post("/script", json=body, headers=AUTH).status_code == 422
    with pytest.raises(KeyError):
        runner.do_step("rate", {"papers": []})


def test_the_owners_keys_stay_with_the_owner(monkeypatch):
    for name in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENALEX_API_KEY"):
        monkeypatch.setenv(name, "owner")
    assert Keys().sample and not OWNER.sample
    assert [Keys(claude="x").get(n) for n in ("claude", "gemini", "openalex")] == ["x", "", ""]


def test_the_chat_searches_only_the_papers_of_its_user():
    asked = []

    def library(request):
        asked.append(request.url.params["user"])
        return httpx2.Response(200, json=[])

    express = httpx2.Client(base_url="http://web", transport=httpx2.MockTransport(library))
    agent.run_tool("search_library", {"query": "eeg", "user": "someone else"}, express, "u1")
    agent.run_tool("get_paper", {"paper_id": "p&user=u2"}, express, "u1")
    assert asked == ["u1", "u1"]


def test_huggingface_asks_for_each_day():
    asked = []

    def answer(request):
        asked.append(request.url.params["date"])
        return httpx2.Response(200, json=[])

    sources.huggingface(httpx2.Client(transport=httpx2.MockTransport(answer)), 8, {"keywords": ["EEG"]})
    assert len(set(asked)) == 8 and max(asked) == f"{datetime.now(UTC):%Y-%m-%d}"
