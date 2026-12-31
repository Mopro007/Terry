"""One small interface over the Claude, Gemini and OpenAI APIs."""

from dataclasses import dataclass

import anthropic
import httpx2
import openai
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from openai.types.responses import Response, ResponseUsage
from pydantic import BaseModel, ValidationError

from .keys import Keys

MAX_OUTPUT_TOKENS = 16_000

# US dollars per million tokens (input, output), checked 2026-12-27.
# https://platform.claude.com/docs/en/about-claude/pricing
# https://aistudio.google.com/docs/pricing (the Gemini free tier costs nothing)
# https://developers.openai.com/api/docs/pricing (checked 2026-12-31)
PRICES = {
    "claude-opus-5-6": (4.00, 20.00),
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-6": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
    "gemini-4-carbon": (4.00, 20.00),
    "gemini-4-hydrogen": (1.50, 7.50),
    "gemini-3.5-flash-lite": (0.30, 2.50),
    "gpt-6.3-astra": (8.00, 40.00),
    "gpt-6.2-sol": (2.00, 10.00),
    "gpt-6.1-terra": (1.00, 5.00),
    "gpt-6-luna": (0.10, 0.50),
}
HAIKU_LONG_PROMPT = 100_000  # Claude Haiku 5.5 costs five times more above this


CACHE_WRITE, CACHE_READ = 1.25, 0.05  # multiples of the input price, for Opus, Sonnet and the GPT models


class ModelError(Exception):
    """A model call failed. The message is meant for the user."""

    def __init__(self, message: str, rate_limited: bool = False):
        super().__init__(message)
        self.rate_limited = rate_limited


@dataclass
class Usage:
    job: str
    model: str
    input_tokens: int
    output_tokens: int
    cache_write_tokens: int = 0
    cache_read_tokens: int = 0

    @property
    def cost(self) -> float | None:
        if self.model not in PRICES:
            return None
        price_in, price_out = PRICES[self.model]
        if self.model == "claude-haiku-5-5" and self.input_tokens > HAIKU_LONG_PROMPT:
            price_in, price_out = price_in * 5, price_out * 5
        paid_input = self.input_tokens + self.cache_write_tokens * CACHE_WRITE + self.cache_read_tokens * CACHE_READ
        return (paid_input * price_in + self.output_tokens * price_out) / 1_000_000

    def as_dict(self) -> dict:
        return {
            "job": self.job,
            "model": self.model,
            "inputTokens": self.input_tokens + self.cache_write_tokens + self.cache_read_tokens,
            "outputTokens": self.output_tokens,
            "cost": self.cost,
        }


def claude_client(keys: Keys) -> anthropic.Anthropic:
    # Without an explicit key, the SDK would look for one in the environment, and that one is the owner's.
    if not (key := keys.get("claude")):
        raise ModelError("This needs a Claude API key. Add yours in Settings.")
    return anthropic.Anthropic(api_key=key)


def gemini_client(keys: Keys) -> genai.Client:
    if not (key := keys.get("gemini")):
        raise ModelError("This needs a Gemini API key. Add yours in Settings.")
    return genai.Client(api_key=key)


def openai_client(keys: Keys) -> openai.OpenAI:
    if not (key := keys.get("openai")):
        raise ModelError("This needs an OpenAI API key. Add yours in Settings.")
    return openai.OpenAI(api_key=key)


def claude_options(model: str) -> dict:
    """Safety filters sometimes decline harmless biology. Claude then retries on
    another Claude model inside the same call. Haiku has no such fallback."""
    if model.startswith("claude-haiku"):
        return {}
    return {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}


def claude_error(model: str, error: Exception) -> ModelError:
    if isinstance(error, anthropic.AuthenticationError):
        return ModelError("Claude rejected the API key. Check the one you gave Terry.")
    if isinstance(error, anthropic.AnthropicError):
        return ModelError(f"{model}: {error}", isinstance(error, anthropic.RateLimitError))
    raise error


def generate[T: BaseModel](
    keys: Keys, job: str, model: str, system: str, prompt: str, schema: type[T]
) -> tuple[T, Usage]:
    """Ask a model for one structured answer."""
    if model.startswith("claude-"):
        return _claude(keys, job, model, system, prompt, schema)
    if model.startswith("gemini-"):
        return _gemini(keys, job, model, system, prompt, schema)
    if model.startswith("gpt-"):
        return _openai(keys, job, model, system, prompt, schema)
    raise ModelError(f"Unknown model '{model}'. Names start with 'claude-', 'gemini-' or 'gpt-'.")


def _claude[T: BaseModel](
    keys: Keys, job: str, model: str, system: str, prompt: str, schema: type[T]
) -> tuple[T, Usage]:
    client = claude_client(keys)
    try:
        response = client.beta.messages.create(
            model=model,
            max_tokens=MAX_OUTPUT_TOKENS,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_config={
                "effort": "medium",
                "format": {"type": "json_schema", "schema": anthropic.transform_schema(schema)},
            },
            **claude_options(model),
        )
    except anthropic.AnthropicError as error:
        raise claude_error(model, error) from error
    if response.stop_reason != "end_turn":
        raise ModelError(f"{model} gave no usable answer (stop reason: {response.stop_reason}).")
    text = next((b.text for b in reversed(response.content) if b.type == "text"), "")
    usage = Usage(job, response.model, response.usage.input_tokens, response.usage.output_tokens)
    return _parse(text, schema, model), usage


def gemini_error(model: str, error: Exception) -> ModelError:
    if isinstance(error, genai_errors.APIError):
        return ModelError(f"{model}: {error.message}", error.code == 429)
    return ModelError(f"{model} could not be reached: {error}")


def gemini_usage(job: str, model: str, meta: genai_types.GenerateContentResponseUsageMetadata) -> Usage:
    # Thinking is billed as output.
    output = (meta.candidates_token_count or 0) + (meta.thoughts_token_count or 0)
    return Usage(job, model, meta.prompt_token_count or 0, output)


def _gemini[T: BaseModel](
    keys: Keys, job: str, model: str, system: str, prompt: str, schema: type[T]
) -> tuple[T, Usage]:
    config = genai_types.GenerateContentConfig(
        system_instruction=system,
        max_output_tokens=MAX_OUTPUT_TOKENS,
        response_mime_type="application/json",
        response_schema=schema,
    )
    try:
        with gemini_client(keys) as client:
            response = client.models.generate_content(model=model, contents=prompt, config=config)
    except (genai_errors.APIError, httpx2.HTTPError) as error:
        raise gemini_error(model, error) from error
    reason = response.candidates[0].finish_reason if response.candidates else None
    if reason != genai_types.FinishReason.STOP:
        raise ModelError(f"{model} gave no usable answer (finish reason: {reason}).")
    return _parse(response.text or "", schema, model), gemini_usage(job, model, response.usage_metadata)


def openai_error(model: str, error: openai.OpenAIError) -> ModelError:
    if isinstance(error, openai.AuthenticationError):
        return ModelError("OpenAI rejected the API key. Check the one you gave Terry.")
    if getattr(error, "code", None) in ("insufficient_quota", "billing_hard_limit_reached"):
        # OpenAI reports this as a rate limit, but waiting does not help.
        return ModelError("Your OpenAI account has no credit left. Add some at platform.openai.com, under Billing.")
    return ModelError(f"{model}: {error}", isinstance(error, openai.RateLimitError))


def openai_usage(job: str, model: str, u: ResponseUsage) -> Usage:
    # OpenAI counts cached tokens as part of the input.
    written, read = u.input_tokens_details.cache_write_tokens or 0, u.input_tokens_details.cached_tokens or 0
    return Usage(job, model, u.input_tokens - written - read, u.output_tokens, written, read)


def openai_problem(response: Response) -> str | None:
    """Why an answer can't be used, or None when it is complete."""
    if response.status != "completed":
        return (response.incomplete_details and response.incomplete_details.reason) or response.status or "unknown"
    refused = any(c.type == "refusal" for item in response.output if item.type == "message" for c in item.content)
    return "refusal" if refused else None


def openai_schema(schema: type[BaseModel]) -> dict:
    """The strict form of a schema. OpenAI's own helper makes it."""
    return openai.pydantic_function_tool(schema)["function"]["parameters"]


def _openai[T: BaseModel](
    keys: Keys, job: str, model: str, system: str, prompt: str, schema: type[T]
) -> tuple[T, Usage]:
    answer = {"type": "json_schema", "name": schema.__name__, "schema": openai_schema(schema), "strict": True}
    try:
        with openai_client(keys) as client:
            response = client.responses.create(
                model=model,
                instructions=system,
                input=prompt,
                max_output_tokens=MAX_OUTPUT_TOKENS,
                reasoning={"effort": "medium"},
                text={"format": answer},
                store=False,
            )
    except openai.OpenAIError as error:
        raise openai_error(model, error) from error
    if problem := openai_problem(response):
        raise ModelError(f"{model} gave no usable answer (reason: {problem}).")
    return _parse(response.output_text, schema, model), openai_usage(job, model, response.usage)


def check_key(provider: str, key: str) -> None:
    """Ask for the list of models, which costs nothing, to see if a new key works."""
    name = {"claude": "Claude", "gemini": "Gemini", "openai": "OpenAI"}[provider]
    try:
        if provider == "claude":
            claude_client(Keys(claude=key)).models.list(limit=1)
        elif provider == "openai":
            with openai_client(Keys(openai=key)) as client:
                client.models.list()
        else:
            with gemini_client(Keys(gemini=key)) as client:
                client.models.list(config={"page_size": 1})
    except openai.PermissionDeniedError as error:
        raise ModelError(f"{name} refused this key: {error}") from error
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError, openai.AuthenticationError) as error:
        raise ModelError(f"{name} did not accept this key. Copy it again, all of it.") from error
    except genai_errors.ClientError as error:
        if error.code == 429:
            return  # a real key that is at its limit right now
        raise ModelError(f"{name} did not accept this key. Copy it again, all of it.") from error
    except (anthropic.AnthropicError, openai.OpenAIError, genai_errors.APIError, httpx2.HTTPError) as error:
        raise ModelError(f"{name} could not check the key just now. Try again in a minute.") from error


def _parse[T: BaseModel](text: str, schema: type[T], model: str) -> T:
    try:
        return schema.model_validate_json(text)
    except ValidationError as error:
        raise ModelError(f"{model} returned an answer in the wrong shape. Try again.") from error
