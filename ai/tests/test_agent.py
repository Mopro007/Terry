"""The chat loop against a local server that speaks Claude's streaming format."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from terry_ai import agent
from terry_ai.keys import OWNER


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
            self.send(sse(*reply), "text/event-stream")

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
    events = list(agent.chat(OWNER, "u1", PAPER, ASK, None, "claude-opus-5-6", server["url"]))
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
    events = list(agent.chat(OWNER, "u1", PAPER, ASK, "Old script", "claude-opus-5-6", server["url"]))
    assert {"type": "proposal", "hook": "H", "body": "B", "reason": "R"} in events


def test_loop_stops_after_six_tool_rounds(server):
    server["replies"] = [([SEARCH], "tool_use")]
    events = list(agent.chat(OWNER, "u1", PAPER, ASK, None, "claude-opus-5-6", server["url"]))
    assert events[-1]["type"] == "error" and "six tool rounds" in events[-1]["message"]
    assert len(server["library"]) == 6


def test_refusal_is_an_error_not_an_answer(server):
    server["replies"] = [([], "refusal")]
    assert "refusal" in list(agent.chat(OWNER, "u1", PAPER, ASK, None, "claude-opus-5-6", server["url"]))[-1]["message"]
