"""One Seat Left — standalone intelligence API (FastAPI).

A thin, typed service layer. All sporting truth, personalisation, inference,
caching and fallback come from the shared JavaScript engine through a warm
Node worker (see engine.py / js_bridge.mjs). Run from this directory:

    uvicorn app:app --port 8000        # Swagger UI at http://127.0.0.1:8000/docs
"""
from __future__ import annotations

import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Path as PathParam, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

try:
    from .engine import BridgeError, BridgeTimeout, BridgeUnavailable, JsBridge
    from .schemas import (CounterfactualRequest, CounterfactualResponse, ErrorBody, ExplainRequest, ExplainResponse,
                          Health, Impact, MatchState, MatchSummary, Metrics, Qualification, Team, Transition)
except ImportError:  # run as `uvicorn app:app` from inside backend/
    from engine import BridgeError, BridgeTimeout, BridgeUnavailable, JsBridge
    from schemas import (CounterfactualRequest, CounterfactualResponse, ErrorBody, ExplainRequest, ExplainResponse,
                         Health, Impact, MatchState, MatchSummary, Metrics, Qualification, Team, Transition)

VERSION = "1.0.0"
ENV_FILE = Path(__file__).resolve().parent / ".env"


def load_env_file(path: Path = ENV_FILE) -> dict[str, str]:
    """Minimal KEY=VALUE reader so no extra dependency is needed. Real env vars win."""
    values: dict[str, str] = {}
    if path.exists():
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                values[key.strip()] = value.strip().strip('"').strip("'")
    return {**values, **os.environ}


CHECKPOINT_DOC = ("Checkpoint id: first-four (ball 58), rain, ball-71, ball-72 (alias turn), second-four (ball 92), "
                  "result, or any recorded delivery such as ball-63. Bare numbers 71 and 72 also work.")
ERRORS = {404: {"model": ErrorBody, "description": "Unknown checkpoint"},
          422: {"model": ErrorBody, "description": "Invalid input"},
          503: {"model": ErrorBody, "description": "Engine worker unavailable"},
          504: {"model": ErrorBody, "description": "Engine worker timed out"}}

DESCRIPTION = """
**Multiple interfaces. One intelligence engine. One source of sporting truth.**

A replay of Afghanistan v Bangladesh, Men's T20 World Cup 2024: the last group match, with one semifinal seat
left for Australia, Afghanistan or Bangladesh.

Every response is computed by the same JavaScript engine the React app ships (`src/intelligence.mjs`), running in
a warm Node worker. Python adds validation, typing and documentation, never sporting rules.

* **Deterministic** — state, qualification, impact, transitions and counterfactuals never call a model.
* **Grounded inference** — `/explain` lets a model *choose* among verified facts; it never writes them. Every answer
  reports its `provider` (`openai`, `mock` or `none`), `outcome` (`verified` or `fallback`) and `cache` state.
* **Metrics** — `/metrics` reports counters for this process only, since it started.

Try: `/state/ball-71` → `/qualification/ball-71` → `/qualification/ball-72` → `/transition/ball-71/ball-72`.
"""

TAGS = [
    {"name": "Service", "description": "Availability and process metrics."},
    {"name": "Match", "description": "Recorded match state (historical data, no inference)."},
    {"name": "Intelligence", "description": "Deterministic qualification, fan impact and semantic change detection."},
    {"name": "Reasoning", "description": "Grounded explanations and hypothetical outcomes."},
]


def create_app(env: dict[str, str] | None = None, timeout: float = 10.0) -> FastAPI:
    settings = {**load_env_file(), **(env or {})}
    bridge = JsBridge(env=settings, timeout=timeout)
    started = time.monotonic()
    endpoint_requests: dict[str, int] = {}

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        bridge.start()
        await bridge.call("health")  # warm the worker before the first real request
        yield
        bridge.stop()

    app = FastAPI(title="One Seat Left — Intelligence API", version=VERSION, description=DESCRIPTION,
                  openapi_tags=TAGS, lifespan=lifespan)
    app.state.bridge = bridge
    origins = [o.strip() for o in settings.get("ALLOWED_ORIGINS",
               "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173").split(",") if o.strip()]
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["Content-Type"])

    @app.middleware("http")
    async def count_requests(request: Request, call_next):
        response = await call_next(request)
        route = request.scope.get("route")
        path = getattr(route, "path", None)
        if path and not path.startswith(("/docs", "/openapi", "/redoc")):
            key = f"{request.method} {path}"
            endpoint_requests[key] = endpoint_requests.get(key, 0) + 1
        return response

    async def engine(method: str, **params: Any) -> Any:
        try:
            return await bridge.call(method, params)
        except BridgeError as error:
            status = {"not-found": 404, "invalid": 422, "bad-request": 400}.get(error.code, 500)
            raise HTTPException(status, error.message) from error
        except BridgeTimeout as error:
            raise HTTPException(504, str(error)) from error
        except BridgeUnavailable as error:
            raise HTTPException(503, str(error)) from error

    checkpoint_param = PathParam(description=CHECKPOINT_DOC, examples=["ball-71"])

    @app.get("/health", response_model=Health, tags=["Service"], summary="Service availability")
    async def health() -> dict[str, Any]:
        worker = await engine("health")
        return {"status": "ok", "service": "one-seat-left", "version": VERSION,
                "uptimeSeconds": int(time.monotonic() - started), "worker": "running", "workerPid": worker["pid"],
                "provider": worker["provider"], "match": worker["match"], "rulesVersion": worker["rulesVersion"]}

    @app.get("/matches", response_model=list[MatchSummary], tags=["Match"], summary="Available matches and checkpoints")
    async def matches() -> Any:
        return await engine("matches")

    @app.get("/state/{checkpoint}", response_model=MatchState, responses=ERRORS, tags=["Match"],
             summary="Recorded match state at a checkpoint")
    async def match_state(checkpoint: str = checkpoint_param) -> Any:
        return await engine("state", checkpoint=checkpoint)

    @app.get("/qualification/{checkpoint}", response_model=Qualification, responses=ERRORS, tags=["Intelligence"],
             summary="Qualification possibilities at a checkpoint",
             description="Distinguishes winning the match (`bangladesh.canWinMatch`) from reaching the semifinal "
                         "(`bangladesh.canQualify`). Compare ball-71 with ball-72.")
    async def qualification(checkpoint: str = checkpoint_param) -> Any:
        return await engine("qualification", checkpoint=checkpoint)

    @app.get("/impact/{checkpoint}", response_model=Impact, responses=ERRORS, tags=["Intelligence"],
             summary="Personalised implications for one fan cohort",
             description="`facts` are identical for every cohort; only `interpretation` changes.")
    async def impact(checkpoint: str = checkpoint_param,
                     team: Team = Query(Team.AUS, description="AUS, BAN or AFG (or the full name).")) -> Any:
        return await engine("impact", checkpoint=checkpoint, team=team.full)

    @app.get("/transition/{from_cp}/{to_cp}", response_model=Transition, responses=ERRORS, tags=["Intelligence"],
             summary="Semantic changes between two checkpoints",
             description="Runs the live notification policy on the jump, per cohort. `from_cp` must come before `to_cp`.")
    async def transition(from_cp: str = PathParam(examples=["ball-71"]), to_cp: str = PathParam(examples=["ball-72"])) -> Any:
        return await engine("transition", **{"from": from_cp, "to": to_cp})

    @app.get("/explanation-plan", tags=["Intelligence"], summary="Where new explanations are needed (generate vs reuse)",
             description="Walks every recorded match event for one fan cohort through the live notification policy. "
                         "`generate` rows are changes in meaning that need a new explanation; every other event reuses "
                         "the current explanation with live numbers. Shows why per-ball LLM calls are unnecessary.")
    async def explanation_plan(team: Team = Query(Team.AUS, description="AUS, BAN or AFG (or the full name).")) -> Any:
        return await engine("explanationPlan", team=team.full)

    @app.post("/explain", response_model=ExplainResponse, responses=ERRORS, tags=["Reasoning"],
              summary="Grounded natural-language explanation",
              description="With `question`: the model picks one permitted fact label for this checkpoint and fan; the "
                          "answer text is the verified fact. Without `question`: the proactive update explanation "
                          "(eligible for the rain revision for AUS/BAN). Repeat a request to see `cache: hit`.")
    async def explain(body: ExplainRequest) -> Any:
        if body.question is None:
            return await engine("explainUpdate", checkpoint=body.checkpoint, team=body.team.full)
        return await engine("explain", question=body.question, checkpoint=body.checkpoint, team=body.team.full,
                            language=body.language)

    @app.post("/counterfactual", response_model=CounterfactualResponse, tags=["Reasoning"],
              responses={422: {"model": ErrorBody, "description": "Impossible or unsupported scenario"}},
              summary="Evaluate a hypothetical finish",
              description="Re-runs the shared qualification rules on a finish that did not happen. Never touches the "
                          "recorded match. Impossible or unsupported inputs return 422 with a message per field.")
    async def counterfactual(body: CounterfactualRequest) -> Any:
        result = await engine("counterfactual", **body.engine_params())
        if not result.get("valid"):
            return JSONResponse(status_code=422, content={"detail": result["errors"]})
        return result

    @app.get("/metrics", response_model=Metrics, tags=["Service"], summary="Actual inference and cache statistics",
             description="Counters for this FastAPI process and its Node worker since start. Not shared with the "
                         "React app's own session metrics.")
    async def metrics() -> Any:
        worker = await engine("metrics")
        return {"scope": "This FastAPI process and its Node worker, since the service started.",
                "process": {"uptimeSeconds": int(time.monotonic() - started), "endpointRequests": dict(endpoint_requests),
                            "worker": {"pid": bridge.pid, **bridge.stats}},
                **worker}

    return app


app = create_app()
