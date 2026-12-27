"""One small interface over the Claude and Gemini APIs."""

import os
from dataclasses import dataclass

import anthropic
import httpx2
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, ValidationError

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


class ModelError(Exception):
    """A model call failed. The message is meant for the user."""


@dataclass
class Usage:
    job: str
    model: str
    input_tokens: int
    output_tokens: int

    @property
    def cost(self) -> float | None:
        if self.model not in PRICES:
            return None
        price_in, price_out = PRICES[self.model]
        if self.model == "claude-haiku-5-5" and self.input_tokens > HAIKU_LONG_PROMPT:
            price_in, price_out = price_in * 5, price_out * 5
        return (self.input_tokens * price_in + self.output_tokens * price_out) / 1_000_000


def has_gemini_key() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY"))


def generate[T: BaseModel](job: str, model: str, system: str, prompt: str, schema: type[T]) -> tuple[T, Usage]:
    """Ask a model for one structured answer."""
    if model.startswith("claude-"):
        return _claude(job, model, system, prompt, schema)
    if model.startswith("gemini-"):
        return _gemini(job, model, system, prompt, schema)
    raise ModelError(f"Unknown model '{model}'. Names start with 'claude-' or 'gemini-'.")


def _claude[T: BaseModel](job: str, model: str, system: str, prompt: str, schema: type[T]) -> tuple[T, Usage]:
    options = {}
    if not model.startswith("claude-haiku"):
        # Safety filters sometimes decline harmless biology. Claude then retries
        # on another Claude model inside the same call. Haiku has no such fallback.
        options = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
    try:
        response = anthropic.Anthropic().beta.messages.create(
            model=model,
            max_tokens=MAX_OUTPUT_TOKENS,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_config={
                "effort": "medium",
                "format": {"type": "json_schema", "schema": anthropic.transform_schema(schema)},
            },
            **options,
        )
    except anthropic.AuthenticationError as error:
        raise ModelError("Claude rejected the API key. Check ANTHROPIC_API_KEY in .env.") from error
    except TypeError as error:
        # The SDK raises this, not its own error type, when it finds no credentials.
        if "authentication" not in str(error):
            raise
        raise ModelError("No Claude credentials found. Put ANTHROPIC_API_KEY in .env.") from error
    except anthropic.AnthropicError as error:
        raise ModelError(f"{model}: {error}") from error
    if response.stop_reason != "end_turn":
        raise ModelError(f"{model} gave no usable answer (stop reason: {response.stop_reason}).")
    text = next((b.text for b in reversed(response.content) if b.type == "text"), "")
    usage = Usage(job, response.model, response.usage.input_tokens, response.usage.output_tokens)
    return _parse(text, schema, model), usage


def _gemini[T: BaseModel](job: str, model: str, system: str, prompt: str, schema: type[T]) -> tuple[T, Usage]:
    if not has_gemini_key():
        raise ModelError(f"{model} needs GEMINI_API_KEY in .env.")
    config = genai_types.GenerateContentConfig(
        system_instruction=system,
        max_output_tokens=MAX_OUTPUT_TOKENS,
        response_mime_type="application/json",
        response_schema=schema,
    )
    try:
        with genai.Client(api_key=os.environ["GEMINI_API_KEY"]) as client:
            response = client.models.generate_content(model=model, contents=prompt, config=config)
    except genai_errors.APIError as error:
        raise ModelError(f"{model}: {error.message}") from error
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


def _parse[T: BaseModel](text: str, schema: type[T], model: str) -> T:
    try:
        return schema.model_validate_json(text)
    except ValidationError as error:
        raise ModelError(f"{model} returned an answer in the wrong shape. Try again.") from error
