"""The chat loop against a local server that speaks Claude's streaming format."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from terry_ai import agent
from terry_ai.keys import OWNER
from terry_ai.prompts import HOME


def sse(blocks, stop_reason):
    events = [
        {
            "type": "message_start",
            "message": {
                "id": "m",
                "type": "message",
                "role": "assistant",
                "model": "claude-opus-5-6",
                "content": [],
                "stop_reason": None,
                "stop_sequence": None,
                "usage": {"input_tokens": 100, "output_tokens": 1, "cache_read_input_tokens": 1000},
            },
        }
    ]
    for i, block in enumerate(blocks):
        if block["type"] == "text":
            start, delta = {"type": "text", "text": ""}, {"type": "text_delta", "text": block["text"]}
        else:
            start = {**block, "input": {}}
            delta = {"type": "input_json_delta", "partial_json": json.dumps(block["input"])}
        events += [
            {"type": "content_block_start", "index": i, "content_block": start},
            {"type": "content_block_delta", "index": i, "delta": delta},
            {"type": "content_block_stop", "index": i},
        ]
    events += [
        {
            "type": "message_delta",
            "delta": {"stop_reason": stop_reason, "stop_sequence": None},
            "usage": {"output_tokens": 20},
        },
        {"type": "message_stop"},
    ]
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()


@pytest.fixture
def server(monkeypatch):
    state = {"replies": [], "claude": [], "library": []}

    class Handler(BaseHTTPRequestHandler):
        def send(self, data, kind):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            state["claude"].append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            reply = state["replies"].pop(0) if len(state["replies"]) > 1 else state["replies"][0]
            self.send(reply if isinstance(reply, bytes) else sse(*reply), "text/event-stream")

        def do_GET(self):
            state["library"].append(self.path)
            self.send(b'[{"id": "1", "title": "Older paper"}]', "application/json")

        def log_message(self, *args):
            pass

    http = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{http.server_port}"
    for name, value in {
        "NO_PROXY": "127.0.0.1",
        "no_proxy": "127.0.0.1",
        "ANTHROPIC_BASE_URL": url,
        "ANTHROPIC_API_KEY": "test",
        "GOOGLE_GEMINI_BASE_URL": url,
        "GEMINI_API_KEY": "test",
        "OPENAI_BASE_URL": url,
        "OPENAI_API_KEY": "test",
    }.items():
        monkeypatch.setenv(name, value)
    state["url"] = url
    yield state
    http.shutdown()


PAPER = {"title": "T", "abstract": "Spikes save energy.", "url": "u"}
ASK = [{"role": "user", "content": "What else have I saved?"}]
SEARCH = {"type": "tool_use", "id": "t1", "name": "search_library", "input": {"query": "spikes"}}


def test_loop_runs_a_tool_then_answers(server):
    server["replies"] = [([SEARCH], "tool_use"), ([{"type": "text", "text": "One older paper."}], "end_turn")]
    events = list(agent.chat(OWNER, "u1", PAPER, ASK, None, "claude-opus-5-6", server["url"], HOME))
    assert [e["type"] for e in events] == ["usage", "tool", "text", "usage"]
    assert server["library"] == ["/internal/library?user=u1&q=spikes"]
    first, second = server["claude"]
    assert "propose_script_edit" not in [t["name"] for t in first["tools"]]
    assert second["messages"][-1]["content"][0]["tool_use_id"] == "t1"
    assert "Older paper" in second["messages"][-1]["content"][0]["content"]
    assert events[0]["cost"] == pytest.approx((100 + 1000 * 0.05) * 4e-6 + 20 * 20e-6)


def test_script_edit_becomes_a_proposal(server):
    edit = {
        "type": "tool_use",
        "id": "t2",
        "name": "propose_script_edit",
        "input": {"hook": "H", "body": "B", "reason": "R"},
    }
    server["replies"] = [([edit], "tool_use"), ([{"type": "text", "text": "Have a look."}], "end_turn")]
    events = list(agent.chat(OWNER, "u1", PAPER, ASK, "Old script", "claude-opus-5-6", server["url"], HOME))
    assert {"type": "proposal", "hook": "H", "body": "B", "reason": "R"} in events


def test_loop_stops_after_six_tool_rounds(server):
    server["replies"] = [([SEARCH], "tool_use")]
    events = list(agent.chat(OWNER, "u1", PAPER, ASK, None, "claude-opus-5-6", server["url"], HOME))
    assert events[-1]["type"] == "error" and "six tool rounds" in events[-1]["message"]
    assert len(server["library"]) == 6


def test_refusal_is_an_error_not_an_answer(server):
    server["replies"] = [([], "refusal")]
    assert (
        "refusal"
        in list(agent.chat(OWNER, "u1", PAPER, ASK, None, "claude-opus-5-6", server["url"], HOME))[-1]["message"]
    )


def gemini(*parts, reason="STOP"):
    """One chunk per part, in Gemini's streaming format. The last one has the finish reason and the usage."""
    chunks = [{"candidates": [{"content": {"role": "model", "parts": [part]}}]} for part in parts] or [{}]
    if reason:
        chunks[-1].setdefault("candidates", [{}])[0]["finishReason"] = reason
    chunks[-1]["usageMetadata"] = {"promptTokenCount": 1000, "candidatesTokenCount": 60, "thoughtsTokenCount": 40}
    return "".join(f"data: {json.dumps(c)}\r\n\r\n" for c in chunks).encode()


def ask_gemini(server, script=None):
    return list(agent.chat(OWNER, "u1", PAPER, ASK, script, "gemini-4-hydrogen", server["url"], HOME))


GEMINI_SEARCH = {
    "functionCall": {"id": "c1", "name": "search_library", "args": {"query": "spikes"}},
    "thoughtSignature": "c2ln",
}


def test_gemini_runs_a_tool_then_answers(server):
    server["replies"] = [
        gemini({"text": "Hidden thinking", "thought": True}, GEMINI_SEARCH),
        gemini({"text": "One older "}, {"text": "paper."}),
    ]
    events = ask_gemini(server)
    assert [e["type"] for e in events] == ["usage", "tool", "text", "text", "usage"]
    assert "".join(e.get("text", "") for e in events) == "One older paper."
    assert events[0]["cost"] == pytest.approx(0.00225)
    assert server["library"] == ["/internal/library?user=u1&q=spikes"]
    first, second = server["claude"]
    names = [f["name"] for f in first["tools"][0]["functionDeclarations"]]
    assert names == ["search_library", "get_paper"]
    assert "Spikes save energy." in str(first["systemInstruction"])
    call, result = second["contents"][-2:]
    assert call["parts"][-1]["thoughtSignature"] == "c2ln"
    answer = result["parts"][0]["functionResponse"]
    assert answer["id"] == "c1" and "Older paper" in answer["response"]["result"]


def test_gemini_script_edit_becomes_a_proposal(server):
    edit = {"functionCall": {"name": "propose_script_edit", "args": {"hook": "H", "body": "B", "reason": "R"}}}
    server["replies"] = [gemini(edit), gemini({"text": "Have a look."})]
    assert {"type": "proposal", "hook": "H", "body": "B", "reason": "R"} in ask_gemini(server, "Old script")


def test_gemini_stops_after_six_tool_rounds(server):
    server["replies"] = [gemini(GEMINI_SEARCH)]
    events = ask_gemini(server)
    assert events[-1]["type"] == "error" and "six tool rounds" in events[-1]["message"]
    assert len(server["library"]) == 6


@pytest.mark.parametrize("reply", [gemini({"text": "Half"}, reason="MAX_TOKENS"), gemini(reason=None)])
def test_a_stopped_gemini_answer_is_an_error(server, reply):
    server["replies"] = [reply]
    assert "stopped early" in ask_gemini(server)[-1]["message"]


def gpt(*output, status="completed", **extra):
    """OpenAI's streaming format: the text in pieces, then the whole response."""
    usage = {
        "input_tokens": 1000,
        "input_tokens_details": {"cached_tokens": 0, "cache_write_tokens": 0},
        "output_tokens": 100,
        "output_tokens_details": {"reasoning_tokens": 0},
        "total_tokens": 1100,
    }
    response = {
        "id": "r",
        "object": "response",
        "model": "gpt-6.2-sol",
        "status": status,
        "output": output,
        "usage": usage,
        **extra,
    }
    events = [
        {"type": "response.output_text.delta", "delta": piece, "item_id": "m", "output_index": 0, "content_index": 0}
        for item in output
        if item["type"] == "message"
        for piece in item["content"][0]["text"].splitlines(keepends=True)
    ]
    events.append({"type": f"response.{status}", "response": response})
    events = [{**e, "sequence_number": i} for i, e in enumerate(events)]
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()


def gpt_says(text):
    content = [{"type": "output_text", "text": text, "annotations": []}]
    return {"type": "message", "id": "m", "role": "assistant", "status": "completed", "content": content}


def gpt_calls(name, args):
    call = {"type": "function_call", "id": "f1", "call_id": "c1", "status": "completed"}
    return {**call, "name": name, "arguments": args if isinstance(args, str) else json.dumps(args)}


def ask_gpt(server, script=None):
    return list(agent.chat(OWNER, "u1", PAPER, ASK, script, "gpt-6.2-sol", server["url"], HOME))


THOUGHT = {"type": "reasoning", "id": "rs1", "summary": [], "encrypted_content": "secret"}


def test_gpt_runs_a_tool_then_answers(server):
    server["replies"] = [
        gpt(THOUGHT, gpt_calls("search_library", {"query": "spikes"})),
        gpt(gpt_says("One older\npaper.")),
    ]
    events = ask_gpt(server)
    assert [e["type"] for e in events] == ["usage", "tool", "text", "text", "usage"]
    assert events[0]["cost"] == pytest.approx(0.003)
    assert server["library"] == ["/internal/library?user=u1&q=spikes"]
    first, second = server["claude"]
    assert [t["name"] for t in first["tools"]] == ["search_library", "get_paper"]
    assert first["store"] is False and "Spikes save energy." in first["instructions"]
    thought, call, result = second["input"][-3:]
    assert thought["encrypted_content"] == "secret" and call["call_id"] == result["call_id"] == "c1"
    assert "Older paper" in result["output"]


def test_gpt_script_edit_becomes_a_proposal(server):
    edit = gpt_calls("propose_script_edit", {"hook": "H", "body": "B", "reason": "R"})
    server["replies"] = [gpt(edit), gpt(gpt_says("Have a look."))]
    assert {"type": "proposal", "hook": "H", "body": "B", "reason": "R"} in ask_gpt(server, "Old script")


def test_gpt_hears_about_a_broken_call(server):
    server["replies"] = [gpt(gpt_calls("search_library", "{")), gpt(gpt_says("Sorry."))]
    assert ask_gpt(server)[-1]["type"] == "usage"
    assert server["claude"][1]["input"][-1]["output"].startswith("Error")


def test_gpt_stops_after_six_tool_rounds(server):
    server["replies"] = [gpt(gpt_calls("search_library", {"query": "spikes"}))]
    events = ask_gpt(server)
    assert events[-1]["type"] == "error" and "six tool rounds" in events[-1]["message"]


def test_a_stopped_gpt_answer_is_an_error(server):
    server["replies"] = [gpt(gpt_says("Half"), status="incomplete", incomplete_details={"reason": "max_output_tokens"})]
    assert "max_output_tokens" in ask_gpt(server)[-1]["message"]
