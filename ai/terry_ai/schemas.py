"""The shapes the models must return."""

from typing import Literal

from pydantic import BaseModel, Field

# The fixed list behind the Trends tab. Free tags would never add up over weeks.
TAGS = [
    "spiking networks", "neuromorphic chips", "energy efficiency", "memory models", "hippocampus",
    "predictive coding", "attention", "reinforcement learning", "dopamine and reward", "continual learning",
    "plasticity", "sleep and replay", "dendrites", "cortical columns", "navigation", "embodied AI",
    "world models", "language models", "vision", "hearing", "touch", "motor control", "speech decoding",
    "handwriting decoding", "neural decoding", "brain implants", "wearable sensing", "EEG", "fMRI",
    "ultrasound", "electrophysiology", "connectome", "brain simulation", "foundation models", "epilepsy",
    "mental health", "neurodegeneration", "sleep", "consciousness", "learning rules",
]  # fmt: skip


class Rating(BaseModel):
    number: int = Field(description="The number of the paper in the list")
    relevance: int = Field(description="0 to 100, from the relevance rubric")
    relevance_reason: str = Field(description="One short sentence")
    area: Literal["core", "bci", "brain_data", "other"]
    appeal: int = Field(description="0 to 100, from the four video questions")
    appeal_reason: str = Field(description="One short sentence")
    tags: list[str] = Field(description="One to four tags from the allowed list")


class Ratings(BaseModel):
    papers: list[Rating]


class NumberedBrief(BaseModel):
    number: int = Field(description="The number of the paper in the list")
    brief: str = Field(description="Two or three plain sentences: what was found and why it matters")


class Briefs(BaseModel):
    papers: list[NumberedBrief]


class Brief(BaseModel):
    brief: str = Field(description="Two or three plain sentences: what was found and why it matters")


class Claim(BaseModel):
    sentence: str = Field(description="The sentence of the script that states the fact, copied exactly")
    quote: str = Field(
        description="One continuous passage copied word for word from the paper that supports the sentence"
    )


class Pronunciation(BaseModel):
    word: str
    say_it_like: str


class Captions(BaseModel):
    instagram: str
    instagram_hashtags: list[str]
    youtube_title: str = Field(description="At most 100 characters")
    youtube_description: str
    youtube_hashtags: list[str]
    linkedin: str
    linkedin_hashtags: list[str]


class Script(BaseModel):
    hook: str = Field(description="The opening: the surprising fact, one to three short sentences")
    body: str = Field(description="The rest of the spoken text, in short paragraphs")
    claims: list[Claim]
    pronunciations: list[Pronunciation]
    captions: Captions

    @property
    def spoken(self) -> str:
        return f"{self.hook.strip()}\n\n{self.body.strip()}"


class Issue(BaseModel):
    sentence: str = Field(description="The sentence with the problem, copied exactly")
    problem: str
    suggested_fix: str


class Review(BaseModel):
    verdict: str = Field(description="One sentence: is this accurate and ready to film?")
    issues: list[Issue]
