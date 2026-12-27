"""The shapes the models must return."""

from pydantic import BaseModel, Field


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
