"""API contract, JavaScript parity and worker lifecycle tests.

Run from the repository root:   python -m pytest backend -q
All inference here uses the labelled mock provider or no provider; no paid API
calls are made.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))
from app import create_app  # noqa: E402
from engine import BridgeError, BridgeTimeout, JsBridge, REPO_ROOT  # noqa: E402

TEAMS = {"AUS": "Australia", "BAN": "Bangladesh", "AFG": "Afghanistan"}
CHECKPOINTS = ["first-four", "rain", "ball-71", "ball-72", "second-four", "result"]
FUTURE = ("105/10", "won by", "South Africa")


@pytest.fixture(scope="module")
def client():
    with TestClient(create_app({"INFERENCE_PROVIDER": "mock", "MOCK_LATENCY_MS": "50"})) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def offline():
    with TestClient(create_app({"INFERENCE_PROVIDER": "none", "OPENAI_API_KEY": ""})) as test_client:
        yield test_client


def js(expression: str):
    """Evaluate an expression against the frontend's own engine modules, directly in Node."""
    script = ("import * as I from './src/intelligence.mjs';"
              f"process.stdout.write(JSON.stringify(await ({expression})));")
    out = subprocess.run(["node", "--input-type=module", "-e", script], cwd=REPO_ROOT, capture_output=True,
                         text=True, encoding="utf-8", check=True)
    return json.loads(out.stdout)


# ── Contracts ────────────────────────────────────────────────────────────────
def test_health_and_docs(client):
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["worker"] == "running" and body["provider"] == "mock"
    assert isinstance(body["workerPid"], int)
    assert client.get("/docs").status_code == 200
    paths = client.get("/openapi.json").json()["paths"]
    for path in ["/health", "/matches", "/state/{checkpoint}", "/qualification/{checkpoint}", "/impact/{checkpoint}",
                 "/transition/{from_cp}/{to_cp}", "/explain", "/counterfactual", "/metrics"]:
        assert path in paths, path


def test_matches(client):
    [match] = client.get("/matches").json()
    assert match["id"] == "t20wc-2024-afg-ban"
    assert [c["id"] for c in match["checkpoints"]] == ["first-four", "rain", "ball-71", "turn", "second-four", "result"]
    assert "ball-63" in match["recordedBalls"]


def test_state_at_ball_71_and_72(client):
    at71 = client.get("/state/ball-71").json()
    at72 = client.get("/state/ball-72").json()
    assert (at71["runs"], at71["wickets"], at71["balls"], at71["target"], at71["quota"]) == (82, 7, 71, 114, 114)
    assert (at72["balls"], at72["runsNeeded"], at72["ballsLeft"], at72["result"]) == (72, 32, 42, None)
    assert client.get("/state/71").json()["checkpoint"] == "ball-71"


def test_ball_71_to_72_boundary(client):
    q71 = client.get("/qualification/ball-71").json()["bangladesh"]
    q72 = client.get("/qualification/ball-72").json()["bangladesh"]
    assert (q71["canWinMatch"], q71["canQualify"], q71["needsExtrasOnly"]) == (True, True, True)
    assert (q72["canWinMatch"], q72["canQualify"]) == (True, False)
    change = client.get("/transition/ball-71/ball-72").json()
    assert change["semanticChanges"] == ["route-closed:Bangladesh", "preferred-outcome:Australia"]
    assert change["bangladesh"] == {"canWinMatch": [True, True], "canQualify": [True, False]}
    assert {t: n["notify"] for t, n in change["notifications"].items()} == {
        "Australia": True, "Bangladesh": True, "Afghanistan": False}
    assert client.get("/transition/rain/ball-71").json()["significant"] is False


def test_fan_cohorts_share_facts(client):
    for checkpoint in CHECKPOINTS:
        views = [client.get(f"/impact/{checkpoint}", params={"team": code}).json() for code in TEAMS]
        assert all(view["facts"] == views[0]["facts"] for view in views), checkpoint
        assert [view["team"] for view in views] == list(TEAMS.values())
    assert client.get("/impact/ball-72?team=Bangladesh").json()["interpretation"]["yourRoute"] == "closed"


def test_event_meaning_and_explanation_plan(client):
    early = {code: client.get(f"/impact/first-four?team={code}").json()["interpretation"]["scoringEvent"]["verdict"] for code in TEAMS}
    late = {code: client.get(f"/impact/second-four?team={code}").json()["interpretation"]["scoringEvent"]["verdict"] for code in TEAMS}
    assert early == {"AUS": "mixed", "BAN": "good", "AFG": "bad"}
    assert late == {"AUS": "good", "BAN": "neutral", "AFG": "bad"}
    plan = client.get("/explanation-plan?team=AUS").json()
    assert (plan["events"], plan["generate"], plan["modelCalls"]) == (52, 3, 1)
    assert plan == js("I.explanationPlan('Australia')")
    assert client.get("/explanation-plan?team=IND").status_code == 422


def test_no_future_leakage(client):
    for checkpoint in CHECKPOINTS[:-1]:
        text = json.dumps([client.get(f"/state/{checkpoint}").json(), client.get(f"/qualification/{checkpoint}").json(),
                           *[client.get(f"/impact/{checkpoint}?team={t}").json() for t in TEAMS]])
        assert not any(marker in text for marker in FUTURE), checkpoint


def test_validation_errors(client):
    assert client.get("/state/nowhere").status_code == 404
    assert client.get("/state/duplicate-turn").status_code == 404
    assert client.get("/impact/ball-72?team=IND").status_code == 422
    assert client.get("/transition/ball-72/ball-71").status_code == 422
    assert client.post("/explain", json={"checkpoint": "ball-72", "team": "AUS", "question": ""}).status_code == 422
    assert client.post("/explain", json={"checkpoint": "ball-72", "question": "x" * 301}).status_code == 422
    assert client.post("/explain", json={"checkpoint": "ball-72", "team": "AFG"}).status_code == 422  # no update route
    bad = client.post("/counterfactual", json={"from": "first-four", "runs": 130, "balls": 73})
    assert bad.status_code == 422 and bad.json()["detail"][0]["field"] == "runs"
    assert client.post("/counterfactual", json={"winner": "Tie"}).json()["detail"][0]["field"] == "winner"
    assert client.post("/counterfactual", json={"runs": "lots", "balls": 73}).status_code == 422


# ── Reasoning ────────────────────────────────────────────────────────────────
def test_counterfactual_is_hypothetical_and_isolated(client):
    before = client.get("/qualification/ball-72").json()
    fast = client.post("/counterfactual", json={"from": "first-four", "runs": 116, "balls": 73}).json()
    slow = client.post("/counterfactual", json={"from": "first-four", "runs": 116, "balls": 74}).json()
    assert (fast["qualifier"], slow["qualifier"], fast["hypothetical"]) == ("Bangladesh", "Australia", True)
    assert client.post("/counterfactual", json={"from": "ball-71", "runs": 119, "balls": 71}).json()["qualifier"] == "Bangladesh"
    assert client.get("/qualification/ball-72").json() == before, "Recorded state unchanged"


def test_explain_cache_and_isolation(client):
    ask = lambda q, **extra: client.post("/explain", json={"checkpoint": "ball-72", "team": "BAN", "question": q, **extra}).json()
    first = ask("Why does the timing matter?")
    repeat = ask("why does the timing matter")
    assert (first["provider"], first["outcome"], first["cache"]) == ("mock", "verified", "miss")
    assert repeat["cache"] == "hit" and repeat["answer"] == first["answer"]
    assert "ball 71" in first["answer"] and not any(marker in first["answer"] for marker in FUTURE)
    assert ask("What is the score?")["cache"] == "miss", "Unrelated question never reuses an answer"
    assert ask("Why does the timing matter?", team="AUS")["cache"] == "miss", "Cohorts are isolated"
    assert ask("What is net run rate?")["topic"] == "What is net run rate?"


def test_update_explanation_through_harness(client):
    first = client.post("/explain", json={"checkpoint": "rain", "team": "AUS"}).json()
    again = client.post("/explain", json={"checkpoint": "rain", "team": "AUS"}).json()
    assert (first["mode"], first["outcome"], first["cache"], again["cache"]) == ("update", "verified", "miss", "hit")
    assert first["enriched"].startswith("Target 114 in 19 overs")


def test_offline_provider_falls_back(offline):
    body = offline.post("/explain", json={"checkpoint": "rain", "team": "AFG", "question": "What is the score?"}).json()
    assert (body["provider"], body["outcome"], body["cache"]) == ("none", "fallback", "bypass")
    assert "33 more runs" in body["answer"]
    update = offline.post("/explain", json={"checkpoint": "rain", "team": "AUS"}).json()
    assert update["outcome"] == "fallback" and update["enriched"] is None and update["deterministic"]


def test_metrics_are_counted(client):
    client.post("/explain", json={"checkpoint": "ball-71", "team": "AUS", "question": "Who needs to win?"})
    client.post("/explain", json={"checkpoint": "ball-71", "team": "AUS", "question": "Who needs to win?"})
    metrics = client.get("/metrics").json()
    assert metrics["inference"]["provider"] == "mock"
    assert metrics["inference"]["cacheHits"] >= 1 and metrics["inference"]["llmAttempts"] == 0
    assert metrics["inference"]["mockSelections"] >= 1
    assert metrics["process"]["endpointRequests"]["POST /explain"] >= 2
    assert metrics["policy"]["evaluations"] >= 3


# ── Parity with the frontend engine ──────────────────────────────────────────
def test_parity_with_javascript_engine(client):
    expected = js("""Object.fromEntries(['first-four','rain','ball-71','ball-72','second-four','result'].map(c => [c, {
        state: I.matchState(c), qualification: I.qualification(c),
        impact: Object.fromEntries(I.teams.map(t => [t, I.impact(c, t)]))}]))""")
    for checkpoint, values in expected.items():
        assert client.get(f"/state/{checkpoint}").json() == values["state"], checkpoint
        assert client.get(f"/qualification/{checkpoint}").json() == values["qualification"], checkpoint
        for code, team in TEAMS.items():
            assert client.get(f"/impact/{checkpoint}?team={code}").json() == values["impact"][team], (checkpoint, team)
    assert client.get("/transition/ball-71/ball-72").json() == js("I.transition('ball-71','ball-72')")
    for case in [{"runs": 116, "balls": 73}, {"runs": 116, "balls": 74}, {"from": "ball-71", "runs": 119, "balls": 72}]:
        assert client.post("/counterfactual", json=case).json() == js(f"I.counterfactual({json.dumps(case)})")


# ── Worker lifecycle ─────────────────────────────────────────────────────────
def test_worker_concurrency_coalescing_timeout_restart_and_shutdown():
    async def scenario():
        bridge = JsBridge(env={"INFERENCE_PROVIDER": "mock", "MOCK_LATENCY_MS": "300", "BRIDGE_TEST_HOOKS": "1"}, timeout=5)
        bridge.start()
        try:
            question = {"question": "Who needs to win?", "checkpoint": "ball-72", "team": "Australia"}
            # Concurrent identical requests share one inference; responses are correlated by id.
            results = await asyncio.gather(*[bridge.call("explain", question) for _ in range(4)],
                                           bridge.call("state", {"checkpoint": "ball-71"}))
            caches = sorted(r["cache"] for r in results[:4])
            assert caches == ["joined", "joined", "joined", "miss"]
            assert results[4]["balls"] == 71
            assert (await bridge.call("metrics"))["inference"]["coalesced"] == 3

            with pytest.raises(BridgeTimeout):
                await bridge.call("sleep", {"ms": 2000}, timeout=0.2)
            with pytest.raises(BridgeError) as unknown:
                await bridge.call("no-such-method")
            assert unknown.value.code == "bad-request"
            assert (await bridge.call("health"))["status"] == "ok", "Worker survives a timeout"

            first_pid = bridge.pid
            with pytest.raises(Exception):
                await bridge.call("crash", timeout=2)
            await asyncio.sleep(0.2)
            assert (await bridge.call("health"))["status"] == "ok", "Worker restarts automatically"
            assert bridge.pid != first_pid and bridge.stats["restarts"] == 1
        finally:
            proc = bridge._proc
            bridge.stop()
            assert proc is None or proc.poll() is not None, "Clean shutdown"
            assert not bridge.running

    asyncio.run(scenario())
