"""Example answers for running Terry without an AI key.

The papers are real arXiv papers. The ratings, briefs and scripts were written
by hand as examples, and the app marks everything here as a sample.
"""

import json
import re
from importlib.resources import files

from .papers import Paper
from .schemas import Captions, Claim, Script

DATA = json.loads((files("terry_ai") / "sample_data.json").read_text(encoding="utf-8"))
BY_ID = {item["paper"]["arxivId"]: item for item in DATA}


def candidates() -> list[dict]:
    return [item["paper"] for item in DATA]


def _item(saved: dict) -> dict:
    return BY_ID.get(saved.get("arxivId"), {})


def rating(saved: dict) -> dict:
    item = _item(saved)
    fields = ("relevance", "relevanceReason", "appeal", "appealReason", "area", "tags")
    default = {"relevance": 0, "appeal": 0, "area": "other", "tags": []}
    return {"key": saved["key"], **default, **{f: item[f] for f in fields if f in item}}


def signals(saved: dict) -> dict:
    return {"key": saved["key"], "hackerNews": 0, "citations": 0}


def brief(saved: dict) -> str:
    return _item(saved).get("brief", saved["abstract"][:200])


def paper(saved: dict) -> Paper:
    text = saved["abstract"]
    return Paper(saved.get("arxivId", ""), saved["title"], saved.get("authors", []), text, text, saved["url"], False)


def script(saved: dict) -> Script:
    if ready := _item(saved).get("script"):
        return Script.model_validate(ready)
    # No hand-written script: show the format with sentences taken from the abstract.
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", saved["abstract"]) if len(s.split()) >= 5][:4]
    caption = f"Sample caption for “{saved['title']}”."
    return Script(
        hook="This is a sample script. Add your AI key, and Terry writes a real one in your style.",
        body="Until then, here is what the paper says.\n\n" + "\n\n".join(sentences),
        claims=[Claim(sentence=s, quote=s) for s in sentences],
        pronunciations=[],
        captions=Captions(
            instagram=caption,
            instagram_hashtags=["#sample"],
            youtube_title="Sample title",
            youtube_description=caption,
            youtube_hashtags=["#sample"],
            linkedin=caption,
            linkedin_hashtags=["#sample"],
        ),
    )


def review() -> dict:
    return {"verdict": "Sample review. With an AI key, a second AI checks the script against the paper.", "issues": []}


def chat_answer(saved: dict, question: str) -> str:
    return (
        f"This is a sample answer, so I can't really answer “{question[:200]}” yet. "
        "With a Claude API key, I read the whole paper, answer from it, search your saved papers and suggest script edits.\n\n"
        f"For now, here is the short version of the paper: {brief(saved)}"
    )


def animations(count: int) -> dict:
    """Three example scenes, spread over a video of `count` words."""

    def item(label: str, icon: str, cue: int, value: float | None = None, unit: str = "", activity: str = "quiet"):
        return {
            "label": label,
            "detail": "",
            "icon": icon,
            "value": value,
            "unit": unit,
            "activity": activity,
            "cue": cue,
        }

    def scene(kind: str, title: str, part: int, items: list) -> dict:
        first = count * part // 7
        span = max(1, count // 7)
        placed = [item(*args[:2], first + i * span // len(items), *args[2:]) for i, args in enumerate(items)]
        return {
            "kind": kind,
            "title": title,
            "first_word": first,
            "last_word": first + span,
            "items": placed,
            "shapes": [],
        }

    return {
        "scenes": [
            scene("steps", "Sample scene: steps", 1, [("Paper", "book"), ("Script", "speech"), ("Video", "camera")]),
            scene(
                "signals",
                "Sample scene: signals",
                3,
                [("Quiet cell", "none", None, "", "rare"), ("Busy cell", "none", None, "", "bursts")],
            ),
            scene("compare", "Sample scene: compare", 5, [("Before", "question"), ("After", "idea")]),
        ]
    }
