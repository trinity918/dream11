"""Client for the warm Node worker (backend/js_bridge.mjs).

FastAPI never re-implements sporting rules. Every call is forwarded over
NDJSON (stdin/stdout) to one long-lived Node process that imports the same
engine as the React app. This module owns that process: start-up handshake,
request correlation, per-call timeouts, concurrency, error propagation,
automatic restart after a crash, and clean shutdown.

A background thread reads stdout, so the bridge works with any asyncio event
loop (including Windows selector loops and TestClient's portal loop).
"""
from __future__ import annotations

import asyncio
import itertools
import json
import logging
import os
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any

log = logging.getLogger("one_seat_left.bridge")

BACKEND_DIR = Path(__file__).resolve().parent
REPO_ROOT = BACKEND_DIR.parent
WORKER = BACKEND_DIR / "js_bridge.mjs"


class BridgeError(Exception):
    """An error reported by the engine (bad input, unknown checkpoint, ...)."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class BridgeUnavailable(Exception):
    """The worker could not be started or died while handling a request."""


class BridgeTimeout(Exception):
    """The worker did not answer within the timeout."""


class JsBridge:
    def __init__(self, env: dict[str, str] | None = None, timeout: float = 10.0, node: str | None = None):
        self.env = {**os.environ, **(env or {})}
        self.timeout = timeout
        self.node = node or self.env.get("NODE_BINARY") or shutil.which("node") or "node"
        self._proc: subprocess.Popen[str] | None = None
        self._pending: dict[int, tuple[asyncio.AbstractEventLoop, asyncio.Future[Any]]] = {}
        self._ids = itertools.count(1)
        self._write_lock = threading.Lock()
        self._start_lock = threading.Lock()
        self.stats = {"starts": 0, "restarts": 0, "calls": 0, "timeouts": 0, "workerErrors": 0}

    # ── lifecycle ────────────────────────────────────────────────────────────
    @property
    def pid(self) -> int | None:
        return self._proc.pid if self.running else None

    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self) -> None:
        with self._start_lock:
            if self.running:
                return
            if self.stats["starts"]:
                self.stats["restarts"] += 1
            self.stats["starts"] += 1
            try:
                self._proc = subprocess.Popen(
                    [self.node, str(WORKER)], cwd=REPO_ROOT, env=self.env,
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    text=True, encoding="utf-8", bufsize=1,
                )
            except OSError as error:  # node missing, permissions, ...
                self._proc = None
                raise BridgeUnavailable(f"Could not start the Node worker: {error}") from error
            proc = self._proc
            threading.Thread(target=self._read_stdout, args=(proc,), daemon=True, name="bridge-stdout").start()
            threading.Thread(target=self._read_stderr, args=(proc,), daemon=True, name="bridge-stderr").start()

    def stop(self, grace: float = 3.0) -> None:
        proc, self._proc = self._proc, None
        if proc is None:
            return
        try:
            if proc.stdin:
                proc.stdin.close()  # the worker drains in-flight requests and exits
            proc.wait(timeout=grace)
        except (OSError, subprocess.TimeoutExpired):
            proc.kill()
            proc.wait(timeout=grace)
        self._fail_all(BridgeUnavailable("The Node worker was stopped."))

    # ── I/O threads ──────────────────────────────────────────────────────────
    def _read_stdout(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.strip()
            if not line:
                continue
            try:
                message = json.loads(line)
            except json.JSONDecodeError:
                log.warning("Ignoring non-protocol worker output: %s", line[:200])
                continue
            entry = self._pending.pop(message.get("id"), None)
            if entry:
                loop, future = entry
                loop.call_soon_threadsafe(_settle, future, message)
        # EOF: the worker exited. Fail whatever it was still working on.
        if proc is self._proc or self._proc is None:
            self._fail_all(BridgeUnavailable(f"The Node worker exited (code {proc.poll()})."))

    def _read_stderr(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stderr is not None
        for line in proc.stderr:
            log.info(line.rstrip())

    def _fail_all(self, error: Exception) -> None:
        pending, self._pending = self._pending, {}
        for loop, future in pending.values():
            loop.call_soon_threadsafe(_fail, future, error)

    # ── calls ────────────────────────────────────────────────────────────────
    async def call(self, method: str, params: dict[str, Any] | None = None, timeout: float | None = None) -> Any:
        if not self.running:
            self.start()  # first use, or automatic restart after a crash
        request_id = next(self._ids)
        loop = asyncio.get_running_loop()
        future: asyncio.Future[Any] = loop.create_future()
        self._pending[request_id] = (loop, future)
        self.stats["calls"] += 1
        line = json.dumps({"id": request_id, "method": method, "params": params or {}}) + "\n"
        try:
            with self._write_lock:
                assert self._proc is not None and self._proc.stdin is not None
                self._proc.stdin.write(line)
                self._proc.stdin.flush()
        except (OSError, AssertionError, ValueError) as error:
            self._pending.pop(request_id, None)
            raise BridgeUnavailable("The Node worker is not accepting requests.") from error
        try:
            message = await asyncio.wait_for(future, timeout or self.timeout)
        except asyncio.TimeoutError as error:
            self._pending.pop(request_id, None)
            self.stats["timeouts"] += 1
            raise BridgeTimeout(f"The engine did not answer '{method}' in time.") from error
        if not message.get("ok"):
            self.stats["workerErrors"] += 1
            error = message.get("error") or {}
            raise BridgeError(error.get("code", "internal"), error.get("message", "Engine error."))
        return message["result"]


def _settle(future: asyncio.Future[Any], message: dict[str, Any]) -> None:
    if not future.done():
        future.set_result(message)


def _fail(future: asyncio.Future[Any], error: Exception) -> None:
    if not future.done():
        future.set_exception(error)
