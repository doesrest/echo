from __future__ import annotations

import json
import time
from contextlib import contextmanager
from typing import Any
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

__all__ = ["Echo", "EchoError"]


class EchoError(Exception):
    def __init__(self, status: int, message: str, field: str | None = None):
        super().__init__(message)
        self.status = status
        self.field = field


class Echo:
    def __init__(self, key: str, url: str = "https://echo.does.rest", timeout: float = 60):
        self._key = key
        self._url = url.rstrip("/")
        self._timeout = timeout
        self.runs = _Runs(self)
        self.tests = _Tests(self)

    def request(self, method: str, path: str, *, query: dict[str, Any] | None = None, body: dict[str, Any] | None = None) -> Any:
        chosen = {name: value for name, value in (query or {}).items() if value is not None}
        given = {name: value for name, value in (body or {}).items() if value is not None}
        request = Request(
            f"{self._url}/v1{path}{'?' + urlencode(chosen) if chosen else ''}",
            method=method,
            data=json.dumps(given).encode() if body is not None else None,
            headers={"Authorization": f"Bearer {self._key}", "Content-Type": "application/json"},
        )
        try:
            with urlopen(request, timeout=self._timeout) as response:
                return json.load(response)
        except HTTPError as error:
            raise _to_error(error) from None


def _to_error(error: HTTPError) -> EchoError:
    try:
        details = json.load(error)["error"]
    except (ValueError, KeyError):
        details = {}
    message = details.get("message", f"The server answered with status {error.code}.")
    return EchoError(error.code, message, details.get("field"))


class _Part:
    def __init__(self, client: Echo):
        self._request = client.request


class _Runs(_Part):
    def start(self, agent: str, *, name: str, input: str | None = None) -> dict[str, Any]:
        return self._request("POST", "/runs", body={"agent": agent, "name": name, "input": input})

    def add_step(self, run: str, *, kind: str, name: str, input: str | None = None, output: str | None = None, problem: str | None = None, tokens: int | None = None, duration: int | None = None) -> bool:
        return self._request("POST", f"/runs/{quote(run, safe='')}/steps", body={"kind": kind, "name": name, "input": input, "output": output, "problem": problem, "tokens": tokens, "duration": duration})["added"]

    def finish(self, run: str, *, output: str | None = None, problem: str | None = None) -> dict[str, Any]:
        return self._request("POST", f"/runs/{quote(run, safe='')}/finish", body={"output": output, "problem": problem})

    def get(self, run: str) -> dict[str, Any]:
        return self._request("GET", f"/runs/{quote(run, safe='')}")

    def list(self, *, status: str | None = None, agent: str | None = None, before: int | None = None, limit: int | None = None) -> list[dict[str, Any]]:
        return self._request("GET", "/runs", query={"status": status, "agent": agent, "before": before, "limit": limit})["runs"]

    def delete(self, run: str) -> bool:
        return self._request("DELETE", f"/runs/{quote(run, safe='')}")["deleted"]

    @contextmanager
    def record(self, agent: str, *, name: str, input: str | None = None):
        recorder = _Recorder(self, self.start(agent, name=name, input=input)["id"])
        try:
            yield recorder
        except Exception as error:
            self.finish(recorder.id, problem=str(error) or type(error).__name__)
            raise
        self.finish(recorder.id, output=recorder.output)


class _Tests(_Part):
    def add(self, name: str, *, url: str, input: str, contains: list[str] | None = None, lacks: list[str] | None = None, run: str | None = None) -> dict[str, Any]:
        return self._request("POST", "/tests", body={"name": name, "url": url, "input": input, "contains": contains, "lacks": lacks, "run": run})

    def run(self, test: str) -> dict[str, Any]:
        return self._request("POST", f"/tests/{quote(test, safe='')}/run")

    def list(self) -> list[dict[str, Any]]:
        return self._request("GET", "/tests")["tests"]

    def remove(self, test: str) -> bool:
        return self._request("DELETE", f"/tests/{quote(test, safe='')}")["removed"]


class _Recorder:
    def __init__(self, runs: _Runs, run: str):
        self._runs = runs
        self.id = run
        self.output: str | None = None

    @contextmanager
    def step(self, kind: str, name: str, *, input: str | None = None):
        step: dict[str, Any] = {}
        started = time.monotonic()
        try:
            yield step
        except Exception as error:
            step["problem"] = str(error) or type(error).__name__
            raise
        finally:
            duration = round((time.monotonic() - started) * 1000)
            self._runs.add_step(self.id, kind=kind, name=name, input=input, duration=duration, **step)
