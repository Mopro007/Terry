"""The paper chat: Terry's one true agent, with a hand-written loop.

Send the messages and the tools, run the tool the model asks for, add the
result, and send again, until the model answers without asking for a tool.
"""

import json
from collections.abc import Iterator

import anthropic
import httpx2
import openai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, ValidationError

from . import prompts, sample
from .config import shared_secret
from .keys import Keys
from .papers import load
from .providers import (
    MAX_OUTPUT_TOKENS,
    ModelError,
    Usage,
    claude_client,
    claude_error,
    claude_options,
    gemini_client,
    gemini_error,
    gemini_usage,
    openai_client,
    openai_error,
    openai_problem,
    openai_schema,
    openai_usage,
)

MAX_TOOL_ROUNDS = 6
TOO_MANY_ROUNDS = "Stopped after six tool rounds. Please ask a narrower question."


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
    keys: Keys,
    user: str,
    saved: dict,
    history: list[dict],
    script: str | None,
    model: str,
    web_url: str,
    speaker: prompts.Speaker,
) -> Iterator[dict]:
    """Yield events for the browser: text, tool, proposal, usage and error."""
    if keys.sample:
        yield {"type": "text", "text": sample.chat_answer(saved, history[-1]["content"])}
        return
    try:
        loops = {"claude": _claude_loop, "gemini": _gemini_loop, "gpt": _openai_loop}
        if not (loop := loops.get(model.split("-")[0])):
            raise ModelError(f"The paper chat does not know the model '{model}'. Choose one in Settings.")
        yield from loop(keys, user, saved, history, script, model, web_url, speaker)
    except ModelError as error:
        yield {"type": "error", "message": str(error)}


def _claude_loop(
    keys: Keys,
    user: str,
    saved: dict,
    history: list[dict],
    script: str | None,
    model: str,
    web_url: str,
    speaker: prompts.Speaker,
) -> Iterator[dict]:
    client = claude_client(keys)
    system = prompts.chat_system(load(saved), script, speaker)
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
                raise ModelError(TOO_MANY_ROUNDS)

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


def _gemini_loop(
    keys: Keys,
    user: str,
    saved: dict,
    history: list[dict],
    script: str | None,
    model: str,
    web_url: str,
    speaker: prompts.Speaker,
) -> Iterator[dict]:
    """The same loop in Gemini's format."""
    declarations = [
        genai_types.FunctionDeclaration(
            name=tool["name"], description=tool["description"], parameters_json_schema=tool["input_schema"]
        )
        for tool in tool_definitions(bool(script))
    ]
    config = genai_types.GenerateContentConfig(
        system_instruction=[block["text"] for block in prompts.chat_system(load(saved), script, speaker)],
        max_output_tokens=MAX_OUTPUT_TOKENS,
        tools=[genai_types.Tool(function_declarations=declarations)],
        automatic_function_calling=genai_types.AutomaticFunctionCallingConfig(disable=True),
    )
    roles = {"user": "user", "assistant": "model"}
    contents = [
        genai_types.Content(role=roles[m["role"]], parts=[genai_types.Part(text=m["content"])]) for m in history
    ]
    headers = {"Authorization": f"Bearer {shared_secret()}"}
    with gemini_client(keys) as client, httpx2.Client(base_url=web_url, headers=headers, timeout=30) as express:
        for round_number in range(MAX_TOOL_ROUNDS + 1):
            parts: list[genai_types.Part] = []
            reason = meta = None
            try:
                for chunk in client.models.generate_content_stream(model=model, contents=contents, config=config):
                    meta = chunk.usage_metadata or meta
                    if not chunk.candidates:
                        continue
                    reason = chunk.candidates[0].finish_reason or reason
                    content = chunk.candidates[0].content
                    for part in (content and content.parts) or []:
                        # Every part goes back as it came: Gemini refuses tool calls without their signatures.
                        parts.append(part)
                        if part.text and not part.thought:
                            yield {"type": "text", "text": part.text}
            except (genai_errors.APIError, httpx2.HTTPError) as error:
                raise gemini_error(model, error) from error

            if meta:
                yield {"type": "usage", **gemini_usage("Paper chat", model, meta).as_dict()}
            if reason != genai_types.FinishReason.STOP:
                raise ModelError(
                    f"The answer stopped early ({reason.value if reason else 'blocked'}). Please ask again."
                )
            calls = [part.function_call for part in parts if part.function_call]
            if not calls:
                return
            if round_number == MAX_TOOL_ROUNDS:
                raise ModelError(TOO_MANY_ROUNDS)

            contents.append(genai_types.Content(role="model", parts=parts))
            results = []
            for call in calls:
                yield {"type": "tool", "label": LABELS.get(call.name, "Working")}
                text, proposal = run_tool(call.name, call.args, express, user)
                if proposal:
                    yield proposal
                outcome = {"error" if text.startswith("Error:") else "result": text}
                results.append(
                    genai_types.Part(
                        function_response=genai_types.FunctionResponse(id=call.id, name=call.name, response=outcome)
                    )
                )
            contents.append(genai_types.Content(role="user", parts=results))


def _openai_loop(
    keys: Keys,
    user: str,
    saved: dict,
    history: list[dict],
    script: str | None,
    model: str,
    web_url: str,
    speaker: prompts.Speaker,
) -> Iterator[dict]:
    """The same loop in OpenAI's format."""
    tools = [
        {
            "type": "function",
            "name": tool["name"],
            "description": tool["description"],
            "parameters": openai_schema(TOOLS[tool["name"]]),
            "strict": True,
        }
        for tool in tool_definitions(bool(script))
    ]
    system = "\n\n".join(block["text"] for block in prompts.chat_system(load(saved), script, speaker))
    messages: list = [{"role": m["role"], "content": m["content"]} for m in history]
    headers = {"Authorization": f"Bearer {shared_secret()}"}
    with openai_client(keys) as client, httpx2.Client(base_url=web_url, headers=headers, timeout=30) as express:
        for round_number in range(MAX_TOOL_ROUNDS + 1):
            reply = None
            try:
                with client.responses.create(
                    model=model,
                    instructions=system,
                    input=messages,
                    tools=tools,
                    max_output_tokens=MAX_OUTPUT_TOKENS,
                    reasoning={"effort": "medium"},
                    store=False,
                    stream=True,
                ) as stream:
                    for event in stream:
                        if event.type == "response.output_text.delta":
                            yield {"type": "text", "text": event.delta}
                        elif event.type in ("response.completed", "response.incomplete", "response.failed"):
                            reply = event.response
            except openai.OpenAIError as error:
                raise openai_error(model, error) from error
            if not reply:
                raise ModelError("The answer was cut off. Please ask again.")

            if reply.usage:
                yield {"type": "usage", **openai_usage("Paper chat", model, reply.usage).as_dict()}
            if problem := openai_problem(reply):
                raise ModelError(f"The answer stopped early ({problem}). Please ask again.")
            calls = [item for item in reply.output if item.type == "function_call"]
            if not calls:
                return
            if round_number == MAX_TOOL_ROUNDS:
                raise ModelError(TOO_MANY_ROUNDS)

            # Its reasoning goes back too, encrypted, because OpenAI stores nothing for us.
            messages += [item.to_dict(mode="json", exclude_none=True) for item in reply.output]
            for call in calls:
                yield {"type": "tool", "label": LABELS.get(call.name, "Working")}
                try:
                    arguments = json.loads(call.arguments)
                except ValueError:
                    arguments = None  # run_tool tells the model that the call is not valid
                text, proposal = run_tool(call.name, arguments, express, user)
                if proposal:
                    yield proposal
                messages.append({"type": "function_call_output", "call_id": call.call_id, "output": text})
