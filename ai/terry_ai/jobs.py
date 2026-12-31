"""The AI jobs behind the app: ratings, briefs, scripts and reviews. Each one has a sample answer."""

import logging
import os
import time

from . import prompts, sample, sources
from .checks import check_claims, speaking_seconds, unsourced_numbers, word_count
from .config import sample_mode
from .papers import Paper, load
from .providers import ModelError, Usage, generate, has_claude_key, has_gemini_key
from .schemas import TAGS, Briefs, Claim, Ratings, Review, Script

log = logging.getLogger(__name__)

CHEAPEST = [("gemini-3.5-flash-lite", has_gemini_key), ("claude-haiku-5-5", has_claude_key)]
RATE_LIMIT_WAITS = (15, 45)  # seconds; the Gemini free tier counts requests per minute


def generate_cheap(job: str, model: str, system: str, prompt: str, schema: type) -> tuple:
    """Use the chosen model, or the cheapest one with a key. If it fails, use the next."""
    available = [name for name, has_key in CHEAPEST if has_key()]
    queue = available if model in ("", "auto") else [model] + [m for m in available if m != model]
    last = ModelError("No AI key is set.")
    for name in queue:
        for wait in (*RATE_LIMIT_WAITS, None):
            try:
                return generate(job, name, system, prompt, schema)
            except ModelError as error:
                log.warning("%s with %s failed: %s", job, name, error)
                last = error
                if not error.rate_limited or wait is None:
                    break
                time.sleep(wait)
    raise last


def rate(papers: list[dict], settings: dict) -> tuple[list[dict], list[Usage]]:
    if sample_mode():
        return [sample.rating(p) for p in papers], []
    prompt = prompts.list_prompt(papers, "Rate every paper.")
    result, usage = generate_cheap(
        "Rate papers", settings.get("model", ""), prompts.rate_system(settings.get("rubric", "")), prompt, Ratings
    )
    by_number = {r.number: r for r in result.papers}
    ratings = []
    for i, paper in enumerate(papers, 1):
        r = by_number.get(i)
        if r is None:
            # One forgotten paper should not cost a whole batch. Express drops unrated papers.
            log.warning("No rating for %s", paper["title"])
            ratings.append({"key": paper["key"], "relevance": 0, "appeal": 0, "area": "other", "tags": []})
            continue
        ratings.append(
            {
                "key": paper["key"],
                "relevance": min(max(r.relevance, 0), 100),
                "relevanceReason": r.relevance_reason,
                "appeal": min(max(r.appeal, 0), 100),
                "appealReason": r.appeal_reason,
                "area": r.area,
                "tags": [t for t in r.tags if t in TAGS][:4],
            }
        )
    return ratings, [usage]


def briefs(papers: list[dict], settings: dict) -> tuple[list[dict], list[Usage]]:
    if sample_mode():
        return [{"key": p["key"], "brief": sample.brief(p)} for p in papers], []
    prompt = prompts.list_prompt(papers, "Write one brief for every paper.")
    result, usage = generate_cheap("Write briefs", settings.get("model", ""), prompts.BRIEF_SYSTEM, prompt, Briefs)
    by_number = {b.number: b.brief for b in result.papers}
    return [{"key": p["key"], "brief": by_number.get(i, "")} for i, p in enumerate(papers, 1)], [usage]


def signals(papers: list[dict]) -> dict:
    """Buzz and citations. A source that is down leaves its numbers out and is reported."""
    if sample_mode():
        return {"signals": [sample.signals(p) for p in papers], "errors": []}
    found = {p["key"]: {"key": p["key"]} for p in papers}
    errors = []
    lookups = {"hackerNews": sources.hacker_news}
    if key := os.environ.get("OPENALEX_API_KEY"):
        lookups["citations"] = lambda client, paper: sources.citations(client, paper, key)
    with sources.new_client() as client:
        for name, lookup in lookups.items():
            try:
                for paper in papers:
                    if paper.get("arxivId") or paper.get("doi"):
                        found[paper["key"]][name] = lookup(client, paper)
            except Exception as error:  # noqa: BLE001 - no outside failure may stop the run
                reason = sources.describe(error)
                log.warning("%s failed: %s", name, reason)
                errors.append(f"{name}: {reason}")
    return {"signals": list(found.values()), "errors": errors}


def pack(script: Script, paper: Paper) -> dict:
    """The script in the shape Express stores, with every check already applied."""
    return {
        "hook": script.hook,
        "body": script.body,
        "claims": [
            {"sentence": c.sentence, "quote": c.quote, "problem": c.problem} for c in check_claims(script, paper.text)
        ],
        "unsourcedNumbers": unsourced_numbers(script),
        "pronunciations": [{"word": p.word, "sayItLike": p.say_it_like} for p in script.pronunciations],
        "captions": {
            "instagram": {"text": script.captions.instagram, "hashtags": script.captions.instagram_hashtags},
            "youtube": {
                "title": script.captions.youtube_title,
                "text": script.captions.youtube_description,
                "hashtags": script.captions.youtube_hashtags,
            },
            "linkedin": {"text": script.captions.linkedin, "hashtags": script.captions.linkedin_hashtags},
        },
        "words": word_count(script.spoken),
        "seconds": speaking_seconds(script.spoken),
        "fullText": paper.full_text,
    }


def write_script(saved: dict, model: str, examples: list[str], structure: str = "") -> tuple[dict, list[Usage]]:
    if sample_mode():
        paper = sample.paper(saved)
        return pack(sample.script(saved), paper), []
    paper = load(saved)
    script, usage = generate(
        "Write script", model, prompts.script_system(examples, structure), prompts.script_prompt(paper), Script
    )
    return pack(script, paper), [usage]


def rewrite(
    saved: dict, model: str, examples: list[str], spoken: str, instruction: str, structure: str = ""
) -> tuple[dict, list[Usage]]:
    if sample_mode():
        raise ModelError("Rewriting needs an AI key. You can still edit the text yourself.")
    paper = load(saved)
    script, usage = generate(
        "Rewrite script",
        model,
        prompts.script_system(examples, structure),
        prompts.rewrite_prompt(paper, spoken, instruction),
        Script,
    )
    return pack(script, paper), [usage]


def review(saved: dict, model: str, draft: dict) -> tuple[dict, list[Usage]]:
    if sample_mode():
        return sample.review(), []
    paper = load(saved)
    claims = [Claim(sentence=c["sentence"], quote=c["quote"]) for c in draft.get("claims", [])]
    script = Script.model_construct(hook=draft["hook"], body=draft["body"], claims=claims)
    result, usage = generate(
        "Review script", model, prompts.REVIEW_SYSTEM, prompts.review_prompt(paper, script), Review
    )
    issues = [{"sentence": i.sentence, "problem": i.problem, "fix": i.suggested_fix} for i in result.issues]
    return {"verdict": result.verdict, "issues": issues}, [usage]
