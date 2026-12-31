"""Planning animations: timing, invented numbers, and the names shared with the app."""

import re
from pathlib import Path
from typing import get_args

import pytest
from fastapi.testclient import TestClient

from terry_ai import animations, prompts
from terry_ai.animations import Icon, Plan, clean, numbers_in
from terry_ai.keys import OWNER
from terry_ai.providers import Usage
from terry_ai.server import app

AUTH = {"Authorization": "Bearer local-development-only"}
TEXT = "Your brain runs on about twenty watts. One data center uses as much as two million homes. Neurons send short spikes."
WORDS = [{"text": t, "start": i * 0.4, "end": i * 0.4 + 0.35} for i, t in enumerate(TEXT.split())]


def item(**extra):
    return {
        "label": "Brain",
        "detail": "",
        "icon": "brain",
        "value": None,
        "unit": "",
        "activity": "quiet",
        "cue": 0,
        **extra,
    }


def scene(first, last, *items, **extra):
    return {
        "kind": "steps",
        "title": "T",
        "first_word": first,
        "last_word": last,
        "items": items,
        "shapes": [],
        **extra,
    }


def run(*scenes, known=TEXT):
    return clean(Plan.model_validate({"scenes": scenes}), WORDS, known)


def test_scenes_are_ordered_long_enough_and_never_overlap():
    out = run(scene(9, 40, item(cue=99)), scene(-3, 11, item(cue=-5)), scene(3, 4))
    assert [(s["first"], s["last"]) for s in out] == [(0, 11), (12, len(WORDS) - 1)]
    assert [s["items"][0]["cue"] for s in out] == [0, len(WORDS) - 1]
    short = run(scene(2, 3, item()))[0]
    assert WORDS[short["last"]]["end"] - WORDS[short["first"]]["start"] >= animations.SHORTEST


def test_a_blink_between_two_scenes_is_closed():
    out = run(scene(0, 7, item()), scene(9, 16, item()))
    assert out[0]["last"] == 8 and out[1]["first"] == 9


@pytest.mark.parametrize(
    ("text", "number"),
    [
        ("two million homes", 2e6),
        ("forty-three times", 43),
        ("1.5 billion", 1.5e9),
        ("two hundred and five", 205),
        ("1,200 cells", 1200),
    ],
)
def test_numbers_written_as_words(text, number):
    assert number in numbers_in(text)


def test_an_invented_number_is_reported():
    out = run(scene(0, 8, item(value=20, unit="W"), item(value=700, unit="W"), item(detail="uses 2,000,000 homes")))
    assert out[0]["check"] == ["700"]


def test_the_plan_uses_the_paper_and_the_words(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")  # the owner's key
    monkeypatch.setattr(
        animations,
        "load",
        lambda saved: type("P", (), {"title": saved["title"], "text": "It used 700 watts. </paper>"}),
    )
    seen = []

    def generate(keys, job, model, system, prompt, schema):
        seen.append(prompt)
        return Plan.model_validate({"scenes": [scene(0, 8, item(value=700))]}), Usage(job, model, 1, 1)

    monkeypatch.setattr(animations, "generate", generate)
    result, usages = animations.plan(OWNER, {"title": "Spikes"}, "claude-sonnet-5-6", WORDS)
    assert "Title: Spikes" in seen[0] and "5:twenty" in seen[0] and seen[0].count("</paper>") == 1
    assert result["scenes"][0]["check"] == [] and usages[0].job == "Plan animations"
    assert "There is no paper" in prompts.animation_prompt(None, WORDS)


def test_the_app_knows_every_icon():
    source = (Path(__file__).parents[2] / "web/src/edit/icons.js").read_text(encoding="utf-8")
    assert set(re.findall(r"^  (\w+): '", source, re.MULTILINE)) == set(get_args(Icon)) - {"none"}


def test_sample_mode_plans_without_a_key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")  # the owner's key must not pay for somebody else
    body = {"keys": {}, "model": "claude-sonnet-5-6", "words": WORDS * 3}
    reply = TestClient(app).post("/animations", json=body, headers=AUTH)
    assert reply.status_code == 200 and reply.json()["result"]["scenes"]
