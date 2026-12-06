"""Saarthi's advocate tools: neutral wording, cards only, and only advocates already shown."""

from __future__ import annotations

import asyncio

import httpx
import pytest

from legalos_orchestrator.agent.registry import close_registry, get_registry, open_registry
from legalos_orchestrator.agent.tools.booking_tool import build_book_appointment_tool
from legalos_orchestrator.agent.tools.lawyer_tool import build_lawyer_tool, format_matches

ADV = {
    "id": "a1", "full_name": "Adv. R. Mehta", "hourly_rate": 1500, "practice_areas": ["Property"],
    "reasons_text": "handles Property; office in Gurugram; speaks Hindi",
}
CASE = {"practice_area": "Property", "state": "Haryana", "city": "Gurugram"}


def _text(command) -> str:
    return command.update["messages"][0].content


class _Resp:
    def __init__(self, status: int, payload: dict):
        self.status_code, self._payload = status, payload

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("err", request=None, response=self)  # type: ignore[arg-type]


def _fake_client(monkeypatch, *, post=None, get=None, calls=None):
    class Client:
        def __init__(self, *a, **kw): ...
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False

        async def post(self, url, json=None, headers=None):
            (calls if calls is not None else []).append(("POST", url, json, headers))
            return post

        async def get(self, url, params=None, headers=None):
            (calls if calls is not None else []).append(("GET", url, params, headers))
            return get

    monkeypatch.setattr(httpx, "AsyncClient", Client)


def test_matches_are_presented_neutrally_with_reasons():
    text = format_matches({"case": CASE, "scope": "city", "advocates": [ADV]})
    assert "Adv. R. Mehta (booking_id: a1)" in text and "office in Gurugram" in text
    assert "₹1,500 per consultation" in text and "first consultation" not in text
    assert "Never call anyone best" in text and "does not rank or endorse" in text


def test_no_match_and_elsewhere_are_said_plainly():
    assert "No verified advocate on BoloVakil handles Property in Gurugram, Haryana" in format_matches(
        {"case": CASE, "scope": "none", "advocates": []}
    )
    assert "not in the user's area" in format_matches({"case": CASE, "scope": "other", "advocates": [ADV]})


def test_find_advocates_sends_the_case_signed_in_and_records_the_results(monkeypatch):
    calls: list = []
    _fake_client(monkeypatch, post=_Resp(200, {"case": CASE, "scope": "city", "advocates": [ADV]}), calls=calls)
    tool = build_lawyer_tool("http://mp")
    state = {"run_id": "r1", "user_token": "tok", "session_id": "conv-9"}
    open_registry("r1")
    try:
        cmd = asyncio.run(tool.coroutine(practice_area="Property", state_name="Haryana", city="Gurugram",
                                         case_summary="Deposit not returned", state=state, tool_call_id="t"))
        method, url, body, headers = calls[0]
        assert url.endswith("/api/v1/lawyers/match") and headers == {"Authorization": "Bearer tok"}
        assert body["case"]["state"] == "Haryana" and body["seed"] == "conv-9" and body["limit"] == 3
        registry = get_registry(state)
        assert registry.lawyer_ids() == {"a1"} and registry.case == CASE
        assert "Adv. R. Mehta" in _text(cmd)
    finally:
        close_registry("r1")


def test_an_outage_is_not_reported_as_no_match(monkeypatch):
    _fake_client(monkeypatch, post=_Resp(503, {}))
    open_registry("r2")
    try:
        cmd = asyncio.run(build_lawyer_tool("http://mp").coroutine(
            practice_area="Property", state={"run_id": "r2", "user_token": "t"}, tool_call_id="t"))
        assert "unavailable right now" in _text(cmd) and "Do not say that no advocate matches" in _text(cmd)
    finally:
        close_registry("r2")


@pytest.mark.parametrize("known", [False, True])
def test_a_booking_card_only_for_advocates_already_shown(monkeypatch, known):
    calls: list = []
    quote = {"lawyer_id": "a1", "lawyer_name": "Adv. R. Mehta", "fee": 1500, "first_free": True, "amount_due": 0}
    _fake_client(monkeypatch, get=_Resp(200, quote), calls=calls)
    tool = build_book_appointment_tool("http://mp")
    state = {"run_id": "r3", "user_token": "tok", "known_advocate_ids": ["a1"] if known else []}
    registry = open_registry("r3")
    try:
        args = dict(lawyer_id="a1", date="2026-12-08", time_slot="10:00 AM",
                    matter_summary="Landlord kept my deposit.", state=state, tool_call_id="t")
        refused = _text(asyncio.run(tool.coroutine(**args)))
        if not known:
            assert "wasn't shown in this conversation" in refused and not calls
            registry.add_lawyers([ADV])  # shown now, in this turn
        cmd = asyncio.run(tool.coroutine(**args))
        assert calls[-1][0] == "GET" and calls[-1][1].endswith("/api/v1/appointments/quote")
        assert registry.booking_proposal == {
            "lawyer_id": "a1", "lawyer_name": "Adv. R. Mehta", "date": "2026-12-08", "time_slot": "10:00 AM",
            "matter_summary": "Landlord kept my deposit.", "citizen_name": "", "fee": 1500, "first_free": True,
            "amount_due": 0,
        }
        assert "Nothing is booked or charged until they tap Confirm" in _text(cmd)
        assert "free (their first consultation" in _text(cmd)
        assert not any(c[0] == "POST" for c in calls)  # never books by itself
    finally:
        close_registry("r3")
