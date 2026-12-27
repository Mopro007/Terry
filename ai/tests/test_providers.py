"""Run the real SDKs against a small local server, so request and reply shapes are exercised."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from terry_ai.providers import ModelError, Usage, generate
from terry_ai.schemas import Brief


@pytest.fixture
def api(monkeypatch):
    state = {"reply": {}, "status": 200, "requests": []}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            state["requests"].append((self.path, dict(self.headers), body))
            data = json.dumps(state["reply"]).encode()
            self.send_response(state["status"])
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", url)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setenv("GOOGLE_GEMINI_BASE_URL", url)
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    yield state
    server.shutdown()


def claude_reply(text, stop_reason="end_turn"):
    return {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "claude-opus-5-6",
        "content": [{"type": "thinking", "thinking": "", "signature": "x"}, {"type": "text", "text": text}],
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {"input_tokens": 1000, "output_tokens": 100},
    }


def test_claude(api):
    api["reply"] = claude_reply('{"brief": "Spikes save energy."}')
    brief, usage = generate("Brief", "claude-opus-5-6", "sys", "paper", Brief)
    assert brief.brief == "Spikes save energy."
    assert usage.cost == pytest.approx(0.006)
    path, headers, body = api["requests"][0]
    assert path.startswith("/v1/messages")
    assert body["fallbacks"] == "default"
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert "server-side-fallback" in {k.lower(): v for k, v in headers.items()}["anthropic-beta"]


def test_haiku_sends_no_fallbacks(api):
    api["reply"] = claude_reply('{"brief": "b"}')
    generate("Brief", "claude-haiku-5-5", "sys", "paper", Brief)
    assert "fallbacks" not in api["requests"][0][2]


@pytest.mark.parametrize("stop", ["refusal", "max_tokens", "schema_enforcement_failed"])
def test_claude_unusable_answers(api, stop):
    api["reply"] = claude_reply('{"brief": "b"}', stop)
    with pytest.raises(ModelError, match=stop):
        generate("Brief", "claude-opus-5-6", "sys", "paper", Brief)


def test_claude_bad_key(api):
    api["status"] = 401
    api["reply"] = {"type": "error", "error": {"type": "authentication_error", "message": "no"}}
    with pytest.raises(ModelError, match="ANTHROPIC_API_KEY"):
        generate("Brief", "claude-opus-5-6", "sys", "paper", Brief)


def test_claude_without_a_key(monkeypatch, tmp_path):
    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9")
    with pytest.raises(ModelError):
        generate("Brief", "claude-opus-5-6", "sys", "paper", Brief)


def test_gemini(api):
    api["reply"] = {
        "candidates": [{"content": {"role": "model", "parts": [{"text": '{"brief": "b"}'}]}, "finishReason": "STOP"}],
        "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 60, "thoughtsTokenCount": 40},
    }
    brief, usage = generate("Brief", "gemini-4-hydrogen", "sys", "paper", Brief)
    assert brief.brief == "b"
    assert usage.output_tokens == 100
    assert usage.cost == pytest.approx(0.00225)


def test_gemini_cut_off(api):
    api["reply"] = {
        "candidates": [{"content": {"role": "model", "parts": [{"text": "{"}]}, "finishReason": "MAX_TOKENS"}]
    }
    with pytest.raises(ModelError, match="MAX_TOKENS"):
        generate("Brief", "gemini-4-hydrogen", "sys", "paper", Brief)


def test_unknown_model():
    with pytest.raises(ModelError, match="Unknown model"):
        generate("Brief", "gpt", "sys", "paper", Brief)


def test_long_haiku_prompt_costs_more():
    assert Usage("j", "claude-haiku-5-5", 200_000, 0).cost == pytest.approx(0.10)
