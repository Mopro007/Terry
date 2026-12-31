"""The paper chat: Terry's one true agent, with a hand-written loop.

Send the messages and the tools, run the tool the model asks for, add the
result, and send again, until the model answers without asking for a tool.
"""

import json
from collections.abc import Iterator

import anthropic
import httpx2
from pydantic import BaseModel, ValidationError

from . import prompts, sample
from .config import shared_secret
from .keys import Keys
from .papers import load
from .providers import MAX_OUTPUT_TOKENS, ModelError, Usage, claude_client, claude_error, claude_options

MAX_TOOL_ROUNDS = 6


class SearchLibrary(BaseModel):
    """Search the papers Terry has already saved, by words in the title, abstract or tags."""

    query: str


class GetPaper(BaseModel):
    """Load the abstract, brief and scores of one saved paper, using an id from search_library."""

    paper_id: str


class ProposeScriptEdit(BaseModel):
    """Suggest a new version of the current script. The user accepts or rejects it."""

    hook: str
    body: str
    reason: str


TOOLS = {"search_library": SearchLibrary, "get_paper": GetPaper, "propose_script_edit": ProposeScriptEdit}
LABELS = {
    "search_library": "Searching your papers",
    "get_paper": "Opening a saved paper",
    "propose_script_edit": "Preparing a script edit",
}


def tool_definitions(has_script: bool) -> list[dict]:
    return [
        {
            "name": name,
            "description": model.__doc__,
            "input_schema": anthropic.transform_schema(model),
            "eager_input_streaming": True,
        }
        for name, model in TOOLS.items()
        if has_script or name != "propose_script_edit"
    ]


def run_tool(name: str, raw: object, express: httpx2.Client, user: str) -> tuple[str, dict | None]:
    """Return the text for the model and, for a script edit, the event for the user."""
    try:
        args = TOOLS[name].model_validate(raw)
    except (KeyError, ValidationError) as error:
        return f"Error: this call is not valid. {error}", None
    if isinstance(args, ProposeScriptEdit):
        return "The user now sees your suggestion and will accept or reject it.", {
            "type": "proposal",
            **args.model_dump(),
        }
    try:
        if isinstance(args, SearchLibrary):
            response = express.get("/internal/library", params={"user": user, "q": args.query})
        else:
            # A made-up id must not reach another endpoint.
            response = express.get("/internal/library", params={"user": user, "id": args.paper_id})
        response.raise_for_status()
        return json.dumps(response.json(), ensure_ascii=False), None
    except httpx2.HTTPError as error:
        return f"Error: the library could not be read. {error}", None


def chat(
    keys: Keys, user: str, saved: dict, history: list[dict], script: str | None, model: str, web_url: str
) -> Iterator[dict]:
    """Yield events for the browser: text, tool, proposal, usage and error."""
    if keys.sample:
        yield {"type": "text", "text": sample.chat_answer(saved, history[-1]["content"])}
        return
    try:
        if not model.startswith("claude-"):
            raise ModelError("The paper chat works with Claude models only. Choose one in Settings.")
        yield from _loop(keys, user, saved, history, script, model, web_url)
    except ModelError as error:
        yield {"type": "error", "message": str(error)}


def _loop(
    keys: Keys, user: str, saved: dict, history: list[dict], script: str | None, model: str, web_url: str
) -> Iterator[dict]:
    client = claude_client(keys)
    system = prompts.chat_system(load(saved), script)
    tools = tool_definitions(bool(script))
    messages: list = [{"role": m["role"], "content": m["content"]} for m in history]
    headers = {"Authorization": f"Bearer {shared_secret()}"}
    with httpx2.Client(base_url=web_url, headers=headers, timeout=30) as express:
        for round_number in range(MAX_TOOL_ROUNDS + 1):
            try:
                with client.beta.messages.stream(
                    model=model,
                    max_tokens=MAX_OUTPUT_TOKENS,
                    system=system,
                    messages=messages,
                    tools=tools,
                    output_config={"effort": "medium"},
                    **claude_options(model),
                ) as stream:
                    for event in stream:
                        if event.type == "text":
                            yield {"type": "text", "text": event.text}
                    reply = stream.get_final_message()
            except anthropic.AnthropicError as error:
                raise claude_error(model, error) from error
            except ValueError as error:
                raise ModelError("The answer was cut off. Please ask again.") from error

            u = reply.usage
            usage = Usage(
                "Paper chat",
                reply.model,
                u.input_tokens,
                u.output_tokens,
                u.cache_creation_input_tokens or 0,
                u.cache_read_input_tokens or 0,
            )
            yield {"type": "usage", **usage.as_dict()}

            if reply.stop_reason == "end_turn":
                return
            if reply.stop_reason != "tool_use":
                raise ModelError(f"The answer stopped early ({reply.stop_reason}). Please ask again.")
            if round_number == MAX_TOOL_ROUNDS:
                raise ModelError("Stopped after six tool rounds. Please ask a narrower question.")

            messages.append({"role": "assistant", "content": reply.content})
            results = []
            for block in reply.content:
                if block.type != "tool_use":
                    continue
                yield {"type": "tool", "label": LABELS.get(block.name, "Working")}
                text, proposal = run_tool(block.name, block.input, express, user)
                if proposal:
                    yield proposal
                results.append(
                    {
                        "type": "tool_result",
                        "tool_use_id": block.id,
                        "content": text,
                        "is_error": text.startswith("Error:"),
                    }
                )
            messages.append({"role": "user", "content": results})
