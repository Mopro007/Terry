"""Whose AI keys pay for a request.

Express sends the keys of the signed-in person with every request, and this service keeps none of them.
The keys in the environment belong to Terry's owner. They are used only when Express says `owner`,
so a missing key can never fall back to them for somebody else.
"""

import os

from pydantic import BaseModel, SecretStr

ENVIRONMENT = {
    "claude": "ANTHROPIC_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "openai": "OPENAI_API_KEY",
    "openalex": "OPENALEX_API_KEY",
}

PROVIDERS = ("claude", "gemini", "openai")


class Keys(BaseModel):
    claude: SecretStr | None = None  # SecretStr keeps a key out of logs and error messages
    gemini: SecretStr | None = None
    openai: SecretStr | None = None
    owner: bool = False

    def get(self, name: str) -> str:
        own = getattr(self, name, None)
        if own and own.get_secret_value():
            return own.get_secret_value()
        return os.environ.get(ENVIRONMENT[name], "") if self.owner else ""

    @property
    def sample(self) -> bool:
        """Without any AI key, Terry answers with saved examples and never pretends they are real."""
        return not any(self.get(provider) for provider in PROVIDERS)


OWNER = Keys(owner=True)
