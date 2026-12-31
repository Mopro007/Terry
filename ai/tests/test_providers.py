"""Run the real SDKs against a small local server, so request and reply shapes are exercised."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from terry_ai.keys import OWNER, Keys
from terry_ai.providers import ModelError, Usage, check_key, generate
from terry_ai.schemas import Brief


@pytest.fixture
def api(monkeypatch):
    state = {"reply": {}, "status": 200, "requests": []}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.do_POST()

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "null")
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
    monkeypatch.setenv("OPENAI_BASE_URL", url)
    monkeypatch.setenv("OPENAI_API_KEY", "test")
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
    brief, usage = generate(OWNER, "Brief", "claude-opus-5-6", "sys", "paper", Brief)
    assert brief.brief == "Spikes save energy."
    assert usage.cost == pytest.approx(0.006)
    path, headers, body = api["requests"][0]
    assert path.startswith("/v1/messages")
    assert body["fallbacks"] == "default"
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert "server-side-fallback" in {k.lower(): v for k, v in headers.items()}["anthropic-beta"]


def test_haiku_sends_no_fallbacks(api):
    api["reply"] = claude_reply('{"brief": "b"}')
    generate(OWNER, "Brief", "claude-haiku-5-5", "sys", "paper", Brief)
    assert "fallbacks" not in api["requests"][0][2]


@pytest.mark.parametrize("stop", ["refusal", "max_tokens", "schema_enforcement_failed"])
def test_claude_unusable_answers(api, stop):
    api["reply"] = claude_reply('{"brief": "b"}', stop)
    with pytest.raises(ModelError, match=stop):
        generate(OWNER, "Brief", "claude-opus-5-6", "sys", "paper", Brief)


def test_claude_bad_key(api):
    api["status"] = 401
    api["reply"] = {"type": "error", "error": {"type": "authentication_error", "message": "no"}}
    with pytest.raises(ModelError, match="rejected the API key"):
        generate(OWNER, "Brief", "claude-opus-5-6", "sys", "paper", Brief)


def sent_key(headers):
    lower = {k.lower(): v for k, v in headers.items()}
    return (
        lower.get("authorization", "").removeprefix("Bearer ") or lower.get("x-api-key") or lower.get("x-goog-api-key")
    )


@pytest.mark.parametrize("model", ["claude-opus-5-6", "gemini-4-hydrogen", "gpt-6.2-sol"])
def test_the_key_of_the_person_pays(api, monkeypatch, model):
    monkeypatch.setenv("ANTHROPIC_AUTH_TOKEN", "owner-token")
    api["status"] = 500 if model.startswith("gemini") else 401
    api["reply"] = {"error": {"type": "x", "message": "no"}}
    for keys, expected in [
        (Keys(claude="hers", gemini="hers", openai="hers"), "hers"),
        (Keys(claude="his", gemini="his", openai="his", owner=True), "his"),
        (OWNER, "test"),
    ]:
        with pytest.raises(ModelError):
            generate(keys, "Brief", model, "sys", "paper", Brief)
        headers = api["requests"][-1][1]
        assert sent_key(headers) == expected
        assert "owner-token" not in str(headers)


@pytest.mark.parametrize("model", ["claude-opus-5-6", "claude-haiku-5-5", "gemini-4-hydrogen", "gpt-6.2-sol"])
@pytest.mark.parametrize("keys", [Keys(), Keys(claude="", gemini="", openai="")])
def test_without_a_key_the_owners_is_never_used(api, model, keys):
    with pytest.raises(ModelError, match="needs an? .* API key"):
        generate(keys, "Brief", model, "sys", "paper", Brief)
    assert api["requests"] == []


def test_a_key_is_never_printed():
    assert "sk-secret" not in repr(Keys(claude="sk-secret")) + str(Keys(gemini="sk-secret"))


@pytest.mark.parametrize("provider", ["claude", "gemini", "openai"])
def test_a_new_key_is_checked(api, provider):
    api["reply"] = {"models": []} if provider == "gemini" else {"object": "list", "data": [], "has_more": False}
    check_key(provider, "new")
    assert "models" in api["requests"][0][0] and sent_key(api["requests"][0][1]) == "new"
    api["status"] = 400 if provider == "gemini" else 401
    api["reply"] = {"error": {"type": "authentication_error", "message": "bad"}}
    with pytest.raises(ModelError, match="did not accept"):
        check_key(provider, "new")


def test_gemini(api):
    api["reply"] = {
        "candidates": [{"content": {"role": "model", "parts": [{"text": '{"brief": "b"}'}]}, "finishReason": "STOP"}],
        "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 60, "thoughtsTokenCount": 40},
    }
    brief, usage = generate(OWNER, "Brief", "gemini-4-hydrogen", "sys", "paper", Brief)
    assert brief.brief == "b"
    assert usage.output_tokens == 100
    assert usage.cost == pytest.approx(0.00225)


def test_gemini_cut_off(api):
    api["reply"] = {
        "candidates": [{"content": {"role": "model", "parts": [{"text": "{"}]}, "finishReason": "MAX_TOKENS"}]
    }
    with pytest.raises(ModelError, match="MAX_TOKENS"):
        generate(OWNER, "Brief", "gemini-4-hydrogen", "sys", "paper", Brief)


def openai_reply(content, status="completed", **extra):
    message = {"type": "message", "id": "m", "role": "assistant", "status": "completed", "content": [content]}
    return {
        "id": "r",
        "object": "response",
        "model": "gpt-6.2-sol",
        "status": status,
        "output": [{"type": "reasoning", "id": "rs", "summary": []}, message],
        "usage": {
            "input_tokens": 3000,
            "input_tokens_details": {"cached_tokens": 1000, "cache_write_tokens": 1000},
            "output_tokens": 100,
            "output_tokens_details": {"reasoning_tokens": 40},
            "total_tokens": 3100,
        },
        **extra,
    }


def said(text):
    return {"type": "output_text", "text": text, "annotations": []}


def test_openai(api):
    api["reply"] = openai_reply(said('{"brief": "b"}'))
    brief, usage = generate(OWNER, "Brief", "gpt-6.2-sol", "sys", "paper", Brief)
    assert brief.brief == "b"
    assert usage.cost == pytest.approx((1000 + 1000 * 1.25 + 1000 * 0.05) * 2e-6 + 100 * 10e-6)
    path, _, body = api["requests"][0]
    assert path.endswith("/responses") and body["store"] is False
    assert body["text"]["format"]["strict"] is True
    assert body["text"]["format"]["schema"]["additionalProperties"] is False


@pytest.mark.parametrize(
    ("reply", "reason"),
    [
        (openai_reply({"type": "refusal", "refusal": "No."}), "refusal"),
        (
            openai_reply(said("{"), "incomplete", incomplete_details={"reason": "max_output_tokens"}),
            "max_output_tokens",
        ),
    ],
)
def test_openai_unusable_answers(api, reply, reason):
    api["reply"] = reply
    with pytest.raises(ModelError, match=reason):
        generate(OWNER, "Brief", "gpt-6.2-sol", "sys", "paper", Brief)


def test_openai_without_credit_is_not_tried_again(api):
    api["status"] = 429
    api["reply"] = {"error": {"type": "insufficient_quota", "code": "insufficient_quota", "message": "no"}}
    with pytest.raises(ModelError, match="no credit left") as caught:
        generate(OWNER, "Brief", "gpt-6-luna", "sys", "paper", Brief)
    assert not caught.value.rate_limited


def test_unknown_model():
    with pytest.raises(ModelError, match="Unknown model"):
        generate(OWNER, "Brief", "llama", "sys", "paper", Brief)


def test_long_haiku_prompt_costs_more():
    assert Usage("j", "claude-haiku-5-5", 200_000, 0).cost == pytest.approx(0.10)
