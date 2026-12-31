"""One small interface over the Claude and Gemini APIs."""

from dataclasses import dataclass

import anthropic
import httpx2
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, ValidationError

from .keys import Keys

MAX_OUTPUT_TOKENS = 16_000

# US dollars per million tokens (input, output), checked 2026-12-27.
# https://platform.claude.com/docs/en/about-claude/pricing
# https://aistudio.google.com/docs/pricing (the Gemini free tier costs nothing)
PRICES = {
    "claude-opus-5-6": (4.00, 20.00),
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-6": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
    "gemini-4-carbon": (4.00, 20.00),
    "gemini-4-hydrogen": (1.50, 7.50),
    "gemini-3.5-flash-lite": (0.30, 2.50),
}
HAIKU_LONG_PROMPT = 100_000  # Claude Haiku 5.5 costs five times more above this


CACHE_WRITE, CACHE_READ = 1.25, 0.05  # multiples of the input price, for Opus and Sonnet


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
    raise ModelError(f"Unknown model '{model}'. Names start with 'claude-' or 'gemini-'.")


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
    except genai_errors.APIError as error:
        raise ModelError(f"{model}: {error.message}", error.code == 429) from error
    except httpx2.HTTPError as error:
        raise ModelError(f"{model} could not be reached: {error}") from error
    reason = response.candidates[0].finish_reason if response.candidates else None
    if reason != genai_types.FinishReason.STOP:
        raise ModelError(f"{model} gave no usable answer (finish reason: {reason}).")
    meta = response.usage_metadata
    usage = Usage(
        job,
        model,
        meta.prompt_token_count or 0,
        # Thinking is billed as output.
        (meta.candidates_token_count or 0) + (meta.thoughts_token_count or 0),
    )
    return _parse(response.text or "", schema, model), usage


def check_key(provider: str, key: str) -> None:
    """Ask for the list of models, which costs nothing, to see if a new key works."""
    name = {"claude": "Claude", "gemini": "Gemini"}[provider]
    try:
        if provider == "claude":
            claude_client(Keys(claude=key)).models.list(limit=1)
        else:
            with gemini_client(Keys(gemini=key)) as client:
                client.models.list(config={"page_size": 1})
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as error:
        raise ModelError(f"{name} did not accept this key. Copy it again, all of it.") from error
    except genai_errors.ClientError as error:
        if error.code == 429:
            return  # a real key that is at its limit right now
        raise ModelError(f"{name} did not accept this key. Copy it again, all of it.") from error
    except (anthropic.AnthropicError, genai_errors.APIError, httpx2.HTTPError) as error:
        raise ModelError(f"{name} could not check the key just now. Try again in a minute.") from error


def _parse[T: BaseModel](text: str, schema: type[T], model: str) -> T:
    try:
        return schema.model_validate_json(text)
    except ValidationError as error:
        raise ModelError(f"{model} returned an answer in the wrong shape. Try again.") from error
