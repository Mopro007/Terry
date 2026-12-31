"""The HTTP side of terry-ai. Only Express may call it, with the shared secret."""

import hmac
import json
import logging
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, SecretStr

from . import agent, animations, fields, jobs, picture, runner
from .config import LOCAL_WEB, shared_secret
from .keys import OWNER, PROVIDERS, Keys
from .papers import PaperError
from .prompts import Speaker
from .providers import ModelError, Usage, check_key

logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx2").setLevel(logging.WARNING)  # its request lines include API keys in URLs
SECRET = shared_secret()


def require_secret(authorization: Annotated[str, Header()] = "") -> None:
    if not hmac.compare_digest(authorization.encode(), f"Bearer {SECRET}".encode()):
        raise HTTPException(401, "Wrong or missing secret")


app = FastAPI(title="terry-ai", docs_url=None, redoc_url=None, openapi_url=None)
Guard = Depends(require_secret)


class RunBody(BaseModel):
    run_id: str
    web_url: str = LOCAL_WEB  # where Express answers; it sends its own address


class AiBody(BaseModel):
    """Every request that can cost money says whose keys pay for it."""

    keys: Keys


class CheckKeyBody(BaseModel):
    provider: Literal["claude", "gemini", "openai"]
    key: SecretStr


class ScriptBody(AiBody):
    paper: dict
    model: str
    examples: list[str] = []
    structure: str = ""
    speaker: Speaker


class RewriteBody(ScriptBody):
    spoken: str
    instruction: str


class ReviewBody(AiBody):
    paper: dict
    model: str
    script: dict


class FieldBody(AiBody):
    description: str
    model: str = ""


class Word(BaseModel):
    text: str
    start: float
    end: float


class AnimationsBody(AiBody):
    paper: dict | None = None
    model: str
    words: list[Word]


class ChatBody(AiBody):
    user: str  # whose saved papers the chat may search
    paper: dict
    model: str
    messages: list[dict]
    script: str | None = None
    speaker: Speaker
    web_url: str = LOCAL_WEB


def answer(result: tuple[dict, list[Usage]]) -> dict:
    data, usages = result
    return {"result": data, "usage": [u.as_dict() for u in usages]}


@app.exception_handler(ModelError)
@app.exception_handler(PaperError)
def known_error(_, error: Exception):
    return JSONResponse({"error": str(error)}, status_code=502)


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/status", dependencies=[Guard])
def status() -> dict:
    """Which keys the environment holds. They belong to the owner."""
    return {provider: bool(OWNER.get(provider)) for provider in PROVIDERS}


@app.post("/run", dependencies=[Guard])
def run(body: RunBody) -> dict:
    return {"started": runner.start(body.run_id, body.web_url)}


@app.post("/check-key", dependencies=[Guard])
def test_key(body: CheckKeyBody) -> dict:
    check_key(body.provider, body.key.get_secret_value())
    return {"result": {"ok": True}}


@app.post("/field", dependencies=[Guard])
def field(body: FieldBody) -> dict:
    return answer(fields.plan(body.keys, body.description, body.model))


@app.post("/script", dependencies=[Guard])
def script(body: ScriptBody) -> dict:
    return answer(jobs.write_script(body.keys, body.paper, body.model, body.examples, body.structure, body.speaker))


@app.post("/rewrite", dependencies=[Guard])
def rewrite(body: RewriteBody) -> dict:
    return answer(
        jobs.rewrite(
            body.keys,
            body.paper,
            body.model,
            body.examples,
            body.spoken,
            body.instruction,
            body.structure,
            body.speaker,
        )
    )


@app.post("/review", dependencies=[Guard])
def review(body: ReviewBody) -> dict:
    return answer(jobs.review(body.keys, body.paper, body.model, body.script))


@app.post("/animations", dependencies=[Guard])
def plan_animations(body: AnimationsBody) -> dict:
    return answer(animations.plan(body.keys, body.paper, body.model, [w.model_dump() for w in body.words]))


class PictureBody(BaseModel):
    paper: dict


@app.post("/picture", dependencies=[Guard])
def paper_picture(body: PictureBody) -> dict:
    """The first page of a paper as a picture. It costs nothing, so it needs no keys."""
    return {"result": picture.first_page(body.paper)}


@app.post("/chat", dependencies=[Guard])
def chat(body: ChatBody) -> StreamingResponse:
    events = agent.chat(
        body.keys, body.user, body.paper, body.messages, body.script, body.model, body.web_url, body.speaker
    )
    lines = (json.dumps(event, ensure_ascii=False) + "\n" for event in events)
    return StreamingResponse(lines, media_type="application/x-ndjson")
