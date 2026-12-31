"""Settings that come from the environment. Locally they live in the .env file at the top of the repo."""

import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

LOCAL_SECRET = "local-development-only"
LOCAL_WEB = "http://127.0.0.1:3000"


def shared_secret() -> str:
    secret = os.environ.get("INTERNAL_SECRET")
    if secret:
        return secret
    if os.environ.get("RENDER"):
        raise RuntimeError("Set INTERNAL_SECRET. terry-ai has a public address, so it must not run without one.")
    return LOCAL_SECRET
