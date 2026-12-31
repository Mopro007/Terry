"""The HTTP side of terry-ai. Only Express may call it, with the shared secret."""

import hmac
import json
import logging
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from . import agent, animations, jobs, runner
from .config import LOCAL_WEB, sample_mode, shared_secret
from .providers import ModelError, Usage, has_claude_key, has_gemini_key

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


class ScriptBody(BaseModel):
    paper: dict
    model: str
    examples: list[str] = []


class RewriteBody(ScriptBody):
    spoken: str
    instruction: str


class ReviewBody(BaseModel):
    paper: dict
    model: str
    script: dict


class Word(BaseModel):
    text: str
    start: float
    end: float


class AnimationsBody(BaseModel):
    paper: dict | None = None
    model: str
    words: list[Word]


class ChatBody(BaseModel):
    paper: dict
    model: str
    messages: list[dict]
    script: str | None = None
    web_url: str = LOCAL_WEB


def answer(result: tuple[dict, list[Usage]]) -> dict:
    data, usages = result
    return {"result": data, "usage": [u.as_dict() for u in usages]}


@app.exception_handler(ModelError)
def model_error(_, error: ModelError):
    return JSONResponse({"error": str(error)}, status_code=502)


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/status", dependencies=[Guard])
def status() -> dict:
    return {"sample": sample_mode(), "claude": has_claude_key(), "gemini": has_gemini_key()}


@app.post("/run", dependencies=[Guard])
def run(body: RunBody) -> dict:
    return {"started": runner.start(body.run_id, body.web_url)}


@app.post("/script", dependencies=[Guard])
def script(body: ScriptBody) -> dict:
    return answer(jobs.write_script(body.paper, body.model, body.examples))


@app.post("/rewrite", dependencies=[Guard])
def rewrite(body: RewriteBody) -> dict:
    return answer(jobs.rewrite(body.paper, body.model, body.examples, body.spoken, body.instruction))


@app.post("/review", dependencies=[Guard])
def review(body: ReviewBody) -> dict:
    return answer(jobs.review(body.paper, body.model, body.script))


@app.post("/animations", dependencies=[Guard])
def plan_animations(body: AnimationsBody) -> dict:
    return answer(animations.plan(body.paper, body.model, [w.model_dump() for w in body.words]))


@app.post("/chat", dependencies=[Guard])
def chat(body: ChatBody) -> StreamingResponse:
    events = agent.chat(body.paper, body.messages, body.script, body.model, body.web_url)
    lines = (json.dumps(event, ensure_ascii=False) + "\n" for event in events)
    return StreamingResponse(lines, media_type="application/x-ndjson")
