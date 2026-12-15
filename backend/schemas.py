"""Pydantic request/response schemas for the One Seat Left intelligence API.

Response models describe the fields clients rely on. Values are produced by
the shared JavaScript engine (src/intelligence.mjs) and passed through
unchanged; nested structures that mirror engine objects are typed loosely.
"""
from __future__ import annotations

from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

TEAM_CODES = {"AUS": "Australia", "BAN": "Bangladesh", "AFG": "Afghanistan"}


class Team(str, Enum):
    """Fan cohort. Codes or full names are accepted."""
    AUS = "AUS"
    BAN = "BAN"
    AFG = "AFG"
    Australia = "Australia"
    Bangladesh = "Bangladesh"
    Afghanistan = "Afghanistan"

    @property
    def full(self) -> str:
        return TEAM_CODES.get(self.value, self.value)


class ErrorBody(BaseModel):
    detail: Any = Field(description="What was wrong with the request.")


# ── Read models ─────────────────────────────────────────────────────────────
class Health(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    uptimeSeconds: int
    worker: str = Field(description="'running' when the warm Node worker answered the health probe.")
    workerPid: Optional[int]
    provider: str = Field(description="Inference provider mode: openai, mock or none.")
    match: str
    rulesVersion: int


class CheckpointRef(BaseModel):
    id: str
    label: str
    frameId: str
    event: str


class MatchSummary(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str
    title: str
    competition: str
    venue: str
    dates: str
    stakes: str
    rulesVersion: int
    checkpoints: list[CheckpointRef]
    recordedBalls: list[str] = Field(description="Every recorded delivery id, also addressable as a checkpoint.")


class MatchState(BaseModel):
    model_config = ConfigDict(extra="allow", json_schema_extra={"examples": [{
        "match": "t20wc-2024-afg-ban", "checkpoint": "ball-71", "label": "Ball 71 · Last open route", "runs": 82,
        "wickets": 7, "balls": 71, "overs": "11.5", "target": 114, "quota": 114, "runsNeeded": 32, "ballsLeft": 43,
        "rainRevised": True, "matchOpen": True, "result": None}]})
    match: str
    checkpoint: str
    label: str
    event: str
    runs: int
    wickets: int
    balls: int = Field(description="Legal balls bowled in the chase.")
    overs: str
    target: int
    quota: int = Field(description="Legal balls available to the chasing side.")
    runsNeeded: int
    ballsLeft: int
    rainRevised: bool
    matchOpen: bool
    result: Optional[dict[str, Any]]
    sources: list[dict[str, str]]


class BangladeshRoute(BaseModel):
    model_config = ConfigDict(extra="allow")
    canWinMatch: bool = Field(description="Can Bangladesh still win the match?")
    canQualify: bool = Field(description="Can Bangladesh still reach the semifinal?")
    lastQualifyingBallExactTarget: int
    lastQualifyingBallWithSix: int
    sixTotal: int
    needsExtrasOnly: bool = Field(description="True when only extras plus a winning hit, with no further legal ball, can still qualify.")
    cutoffsByTotal: list[dict[str, Any]]


class Qualification(BaseModel):
    model_config = ConfigDict(extra="allow")
    match: str
    checkpoint: str
    decided: bool
    qualifier: Optional[str]
    routes: dict[str, dict[str, Any]]
    bangladesh: BangladeshRoute
    conditions: dict[str, str]
    outcomes: list[dict[str, Any]]
    boundaryTest: dict[str, Any]
    standingsBefore: list[dict[str, Any]]
    constraints: list[str]


class Impact(BaseModel):
    model_config = ConfigDict(extra="allow")
    match: str
    checkpoint: str
    team: str
    facts: dict[str, Any] = Field(description="Identical for every fan cohort at this checkpoint.")
    interpretation: dict[str, Any] = Field(description="What the same facts mean for this cohort.")


class Transition(BaseModel):
    model_config = ConfigDict(extra="allow")
    match: str
    from_: str = Field(alias="from")
    to: str
    delta: dict[str, Any]
    semanticChanges: list[str] = Field(description="Machine-readable changes in meaning, e.g. route-closed:Bangladesh.")
    changes: list[str]
    significant: bool
    routes: dict[str, dict[str, bool]]
    bangladesh: dict[str, list[bool]]
    notifications: dict[str, dict[str, Any]] = Field(description="What the live notification policy would do for each cohort.")


# ── Commands ────────────────────────────────────────────────────────────────
class ExplainRequest(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [
        {"checkpoint": "ball-72", "team": "BAN", "question": "Can we still qualify?"},
        {"checkpoint": "ball-71", "team": "AUS", "question": "What is net run rate?"},
        {"checkpoint": "rain", "team": "AUS"},
    ]})
    checkpoint: str = Field(description="Checkpoint id, e.g. ball-71, ball-72, rain, first-four, result.", examples=["ball-72"])
    team: Team = Field(default=Team.AUS)
    question: Optional[str] = Field(default=None, max_length=300,
        description="A fan's question. Omit it to request the proactive update explanation for this checkpoint.")
    language: Literal["en"] = "en"


class ExplainResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    mode: Literal["question", "update"]
    checkpoint: str
    team: str
    provider: str = Field(description="openai = real model, mock = labelled stand-in, none = deterministic only.")
    outcome: str = Field(description="verified (model choice passed validation) or fallback (deterministic).")
    cache: Optional[str] = Field(default=None, description="miss, hit, joined (coalesced) or bypass.")
    latencyMs: Optional[int] = None


class CounterfactualRequest(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [
        {"from": "first-four", "winner": "Bangladesh", "runs": 116, "balls": 73},
        {"from": "first-four", "winner": "Bangladesh", "runs": 116, "balls": 74},
        {"from": "ball-71", "winner": "Bangladesh", "runs": 119, "balls": 71},
    ]})
    from_: str = Field(default="first-four", alias="from", description="Recorded starting point: first-four, rain, ball-71, turn (ball 72) or second-four.")
    winner: str = Field(default="Bangladesh", description="Bangladesh or Afghanistan. Ties and no-results are not modelled.")
    target: Optional[int] = Field(default=None, description="Defaults to the target at the starting point.")
    quota: Optional[int] = Field(default=None, description="Legal balls available. Defaults to the starting point's.")
    runs: Optional[int] = Field(default=None, description="Bangladesh's winning total (Bangladesh wins only).")
    balls: Optional[int] = Field(default=None, description="Legal ball on which Bangladesh win (Bangladesh wins only).")

    def engine_params(self) -> dict[str, Any]:
        params = {"from": self.from_, "winner": self.winner}
        for key in ("target", "quota", "runs", "balls"):
            value = getattr(self, key)
            if value is not None:
                params[key] = value
        return params


class CounterfactualResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    valid: Literal[True]
    hypothetical: Literal[True] = Field(description="Always true: nothing here changes the recorded match.")
    qualifier: str
    explanation: str


class Metrics(BaseModel):
    model_config = ConfigDict(extra="allow")
    scope: str
    process: dict[str, Any]
    inference: dict[str, Any]
    insights: dict[str, Any]
    policy: dict[str, Any]
    counterfactual: dict[str, Any]
