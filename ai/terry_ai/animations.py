"""Plan the animations of a video. The model plans the scenes, and the person's own device draws them."""

import re
from bisect import bisect_right
from typing import Literal

from pydantic import BaseModel, Field

from . import prompts, sample
from .keys import Keys
from .papers import Paper, load
from .providers import Usage, generate

SHORTEST, LONGEST = 2.5, 14.0  # seconds
GAP = 1.0  # seconds with only the speaker, or none at all
MOST_ITEMS, MOST_SHAPES = 5, 14

# The same names as in web/src/edit/icons.js. A test compares them.
Icon = Literal[
    "none", "brain", "chip", "spark", "idea", "eye", "ear", "hand", "memory", "clock", "battery_low", "battery_full",
    "house", "factory", "network", "signal", "server", "search", "target", "shield", "lock", "person", "people",
    "book", "moon", "sun", "place", "path", "layers", "puzzle", "repeat", "up", "down", "microscope", "dna", "pill",
    "heart", "robot", "speech", "mic", "camera", "image", "car", "leaf", "flame", "cold", "drop", "scale", "gauge",
    "yes", "no", "question", "star", "rocket", "delete", "filter", "magnet", "waves", "atom", "world", "phone",
    "computer", "money",
]  # fmt: skip


class Item(BaseModel):
    label: str = Field(description="One to three words, at most 22 characters")
    detail: str = Field(description="A few more words, at most 40 characters, or an empty string")
    icon: Icon
    value: float | None = Field(description="The number for bars, compare and number scenes. Otherwise null")
    unit: str = Field(description="The unit of the value, such as W or %, or an empty string")
    activity: Literal["quiet", "rare", "steady", "bursts"] = Field(description="Only for signals scenes")
    cue: int = Field(description="The number of the spoken word at which this item appears")


class Shape(BaseModel):
    """One part of a free drawing, on a grid from 0 to 100 in both directions. 0,0 is the top left."""

    type: Literal["circle", "box", "line", "arrow", "text", "icon", "dots", "wave"]
    x: float = Field(description="Center of the shape. For a line, arrow or wave: where it starts")
    y: float
    width: float = Field(description="For a line, arrow or wave: 0")
    height: float
    to_x: float = Field(description="Where a line, arrow or wave ends. Otherwise 0")
    to_y: float
    text: str = Field(description="At most 18 characters, inside a box or circle or as text. Otherwise empty")
    icon: Icon
    highlight: bool = Field(description="True for the one or two parts that matter most")
    motion: Literal["none", "pulse", "flow", "spin", "shake", "drift"]
    cue: int = Field(description="The number of the spoken word at which this shape appears")


class Scene(BaseModel):
    kind: Literal["steps", "cycle", "hub", "compare", "bars", "number", "network", "signals", "drawing"]
    title: str = Field(description="What the viewer should understand, at most 40 characters")
    first_word: int
    last_word: int
    items: list[Item] = Field(description="One to five items. Empty for a drawing")
    shapes: list[Shape] = Field(description="Only for a drawing: 3 to 14 shapes. Otherwise empty")


class Plan(BaseModel):
    scenes: list[Scene]


def wanted(seconds: float) -> int:
    """About one scene for each 12 seconds. The viewer should also see the speaker."""
    return max(1, min(12, round(seconds / 12)))


def plan(keys: Keys, saved: dict | None, model: str, words: list[dict]) -> tuple[dict, list[Usage]]:
    """`words`: [{text, start, end}] of the edited video. `saved`: the paper, if the video is about one."""
    spoken = " ".join(w["text"] for w in words)
    if keys.sample:
        return {"scenes": clean(Plan.model_validate(sample.animations(len(words))), words, spoken)}, []
    paper = load(saved) if saved else None
    count = wanted(words[-1]["end"] - words[0]["start"])
    result, usage = generate(
        keys, "Plan animations", model, prompts.animation_system(count), prompts.animation_prompt(paper, words), Plan
    )
    return {"scenes": clean(result, words, f"{source(paper)}\n{spoken}")}, [usage]


def source(paper: Paper | None) -> str:
    return paper.text if paper else ""


def clean(result: Plan, words: list[dict], known_text: str) -> list[dict]:
    """Put the scenes in order, keep each one long enough to read, and find numbers that nobody said or wrote."""
    last = len(words) - 1
    known = numbers_in(known_text)
    starts = [w["start"] for w in words]
    scenes = []
    after = 0  # the next word that is still free
    for scene in sorted(result.scenes, key=lambda s: s.first_word):
        parts = scene.shapes if scene.kind == "drawing" else scene.items
        first = max(after, min(last, scene.first_word))
        if not parts or first > last or first > scene.last_word:
            continue
        start = words[first]["start"]
        end = max(first, min(last, scene.last_word))
        while end < last and words[end]["end"] - start < SHORTEST:
            end += 1
        end = min(end, max(first, bisect_right(starts, start + LONGEST) - 1))
        if words[end]["end"] - start < SHORTEST:
            continue
        # A blink of the speaker between two scenes only distracts, so let the first one stay.
        if scenes and start - words[scenes[-1]["last"]]["end"] < GAP:
            scenes[-1]["last"] = first - 1
        after = end + 1
        out = {"kind": scene.kind, "title": short(scene.title, 48), "first": first, "last": end}
        cue = lambda part: max(first, min(end, part.cue))  # noqa: B023 - used only in this round
        if scene.kind == "drawing":
            out["shapes"] = [
                {**s.model_dump(), "text": short(s.text, 24), "cue": cue(s)} for s in scene.shapes[:MOST_SHAPES]
            ]
        else:
            out["items"] = [
                {**i.model_dump(), "label": short(i.label, 28), "detail": short(i.detail, 48),
                 "unit": short(i.unit, 12), "cue": cue(i)}
                for i in scene.items[:MOST_ITEMS]
            ]  # fmt: skip
        out["check"] = unknown_numbers(out, known)
        scenes.append(out)
    return scenes


def short(text: str, limit: int) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    return text[: limit - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"


NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
SMALL = {
    w: i
    for i, w in enumerate(
        [
            "zero",
            "one",
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
            "ten",
            "eleven",
            "twelve",
            "thirteen",
            "fourteen",
            "fifteen",
            "sixteen",
            "seventeen",
            "eighteen",
            "nineteen",
        ]
    )
} | {w: i * 10 for i, w in enumerate(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"], 2)}
BIG = {"thousand": 1e3, "million": 1e6, "billion": 1e9, "trillion": 1e12}


def numbers_in(text: str) -> set[float]:
    """Every number in a text, also the ones written as words: "20 watts", "two million", "1.5 billion"."""
    found = set()
    total, part, open_number = 0.0, 0.0, False
    tokens = re.findall(r"\d[\d,]*(?:\.\d+)?|[a-z]+", text.lower())
    for token in [*tokens, ""]:
        if token[:1].isdigit() or token in SMALL:
            value = float(token.replace(",", "")) if token[:1].isdigit() else float(SMALL[token])
            found.add(value)
            # "forty" "three" belongs together. Two separate numbers do not.
            if open_number and not (part % 10 == 0 and part % 100 and value < 10) and part % 100:
                found.add(total + part)
                total, part = 0.0, 0.0
            part += value
            open_number = True
        elif token == "hundred" and open_number:
            part = (part or 1) * 100
        elif token in BIG and open_number:
            total += (part or 1) * BIG[token]
            part = 0.0
            found.add(total)
        elif token == "and" and open_number:
            continue
        elif open_number:
            found.add(total + part)
            total, part, open_number = 0.0, 0.0, False
    return found


def unknown_numbers(scene: dict, known: set[float]) -> list[str]:
    """Numbers on the screen that are neither in the paper nor in the video. The person has to check them."""
    parts = scene.get("items") or scene.get("shapes")
    texts = " ".join([scene["title"], *(str(p.get(f, "")) for p in parts for f in ("label", "detail", "text", "unit"))])
    written = numbers_in(texts)
    shown = {n for n in written if n > 10 or n % 1} | {p["value"] for p in parts if p.get("value") is not None}
    return [f"{n:,.10g}" for n in sorted(shown) if not any(abs(n - k) <= abs(n) * 1e-6 for k in known)]
