"""The weekly run. Express decides the next step and stores every result, and this loop only does the work.

Because nothing is kept here, a run that dies halfway continues from the last stored step.
"""

import logging
import threading

import httpx2

from . import jobs, sample, sources
from .config import sample_mode, shared_secret
from .providers import ModelError

log = logging.getLogger(__name__)
_active: set[str] = set()
_lock = threading.Lock()


def do_step(step: str, data: dict) -> dict:
    settings = data.get("settings", {})
    if step == "fetch":
        if sample_mode():
            return {"papers": sample.candidates() if data["source"] == "arxiv" else []}
        return {"papers": sources.fetch(data["source"], data.get("days", 7), settings.get("keywords", []))}
    if step == "rate":
        ratings, usages = jobs.rate(data["papers"], settings)
        return {"ratings": ratings, "usage": [u.as_dict() for u in usages]}
    if step == "signals":
        return jobs.signals(data["papers"])
    if step == "brief":
        briefs, usages = jobs.briefs(data["papers"], settings)
        return {"briefs": briefs, "usage": [u.as_dict() for u in usages]}
    raise ValueError(f"Unknown step {step}")


def work(run_id: str, web_url: str) -> None:
    headers = {"Authorization": f"Bearer {shared_secret()}"}
    try:
        with httpx2.Client(base_url=web_url, headers=headers, timeout=60) as express:
            while True:
                response = express.get(f"/internal/runs/{run_id}/next")
                response.raise_for_status()
                task = response.json()
                if not task.get("step"):
                    return
                try:
                    body = {"result": do_step(task["step"], task)}
                except Exception as error:  # noqa: BLE001 - Express decides if the run can go on
                    reason = str(error) if isinstance(error, ModelError) else sources.describe(error)
                    log.warning("Step %s failed: %s", task["step"], reason)
                    body = {"error": reason}
                response = express.post(f"/internal/runs/{run_id}/steps/{task['step']}", json=body)
                response.raise_for_status()
    except Exception:
        # Express notices the silence and starts the run again at the next ping.
        log.exception("Run %s stopped", run_id)
    finally:
        with _lock:
            _active.discard(run_id)


def start(run_id: str, web_url: str) -> bool:
    with _lock:
        if run_id in _active:
            return False
        _active.add(run_id)
    threading.Thread(target=work, args=(run_id, web_url), daemon=True).start()
    return True
