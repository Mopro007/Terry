"""Settings that come from the environment. Locally they live in the .env file at the top of the repo."""

import os
from pathlib import Path

from dotenv import load_dotenv

from .providers import has_claude_key, has_gemini_key

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

LOCAL_SECRET = "local-development-only"


def web_url() -> str:
    return os.environ.get("WEB_URL", "http://127.0.0.1:3000").rstrip("/")


def shared_secret() -> str:
    secret = os.environ.get("INTERNAL_SECRET")
    if secret:
        return secret
    if os.environ.get("RENDER"):
        raise RuntimeError("Set INTERNAL_SECRET. terry-ai has a public address, so it must not run without one.")
    return LOCAL_SECRET


def sample_mode() -> bool:
    """Without any AI key, Terry runs on saved example answers and never pretends they are real."""
    return not (has_claude_key() or has_gemini_key())
