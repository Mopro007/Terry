"""The shapes the models must return."""

from pydantic import BaseModel, Field


class Rating(BaseModel):
    number: int = Field(description="The number of the paper in the list")
    relevance: int = Field(description="0 to 100, from the relevance rubric")
    relevance_reason: str = Field(description="One short sentence")
    area: str = Field(description="One of the allowed areas")
    appeal: int = Field(description="0 to 100, from the four video questions")
    appeal_reason: str = Field(description="One short sentence")
    tags: list[str] = Field(description="One to four tags from the allowed list")


class Ratings(BaseModel):
    papers: list[Rating]


class FieldPart(BaseModel):
    name: str = Field(description="Two to four words, shown as a filter in the app")
    about: str = Field(description="What belongs here, as a short phrase that continues 'papers about'")


class FieldPlan(BaseModel):
    understood: bool = Field(description="False when the text does not describe a field with research papers")
    name: str = Field(description="The field in one to four words, such as 'Ocean life'")
    scope: str = Field(description="The field inside a sentence, such as 'ocean life and marine biology'")
    keywords: list[str] = Field(description="15 to 25 search words that abstracts of relevant papers use")
    arxiv_all: list[str] = Field(description="arXiv categories that lie completely inside the field. Often empty")
    arxiv_matching: list[str] = Field(description="arXiv categories where papers with a search word are relevant")
    biorxiv: list[str] = Field(description="bioRxiv categories where papers with a search word are relevant")
    medrxiv: list[str] = Field(description="medRxiv categories where papers with a search word are relevant")
    thin: bool = Field(description="True when these sources hold few papers about the field, as with history or law")
    parts: list[FieldPart] = Field(description="Exactly three parts that divide the field")
    topics: list[str] = Field(
        description="20 to 30 short topics for a chart of what is rising, one to three words each"
    )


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
    hook: str = Field(description="The opening, one to three short sentences")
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
