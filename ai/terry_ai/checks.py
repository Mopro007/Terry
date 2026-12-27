"""Plain-code checks on a draft. No AI here, so a model cannot talk its way past them."""

import re
import unicodedata
from dataclasses import dataclass

from .schemas import Script

WORDS_PER_MINUTE = 150
MIN_WORDS, MAX_WORDS = 130, 180
MIN_QUOTE_WORDS = 5


@dataclass
class ClaimCheck:
    sentence: str
    quote: str
    problem: str | None


def squash(text: str) -> str:
    """Keep only letters and digits.

    PDF text breaks words over lines, joins letters into ligatures and changes
    quote marks. Ignoring all of that still leaves every word and number in
    order, so a changed word or number never matches.
    """
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def check_claims(script: Script, paper_text: str) -> list[ClaimCheck]:
    paper, spoken = squash(paper_text), squash(script.spoken)
    results = []
    for claim in script.claims:
        problem = None
        if len(claim.quote.split()) < MIN_QUOTE_WORDS:
            problem = "the quote is too short to prove anything"
        elif squash(claim.quote) not in paper:
            problem = "the quote is not in the paper"
        elif not squash(claim.sentence) or squash(claim.sentence) not in spoken:
            problem = "the sentence is not in the script"
        results.append(ClaimCheck(claim.sentence, claim.quote, problem))
    return results


def unsourced_numbers(script: Script) -> list[str]:
    """Sentences with digits that no claim covers."""
    covered = [squash(claim.sentence) for claim in script.claims]
    sentences = re.split(r"(?<=[.!?])\s+", script.spoken)
    return [
        s
        for s in sentences
        if re.search(r"\d", s) and not any(squash(s) in c or (c and c in squash(s)) for c in covered)
    ]


def word_count(text: str) -> int:
    return len(text.split())


def speaking_seconds(text: str) -> int:
    return round(word_count(text) / WORDS_PER_MINUTE * 60)
