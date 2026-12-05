"""The case-matching API, the fee quote and paid-before-notified bookings."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api import marketplace_api as api
from app.constants import PRIYA_LAWYER_ID
from tests.helpers import auth, book

PRIYA = str(PRIYA_LAWYER_ID)  # seeded: Criminal + Constitutional, Delhi, English/Hindi, ₹4,500


def _match(client: TestClient, case: dict, **extra):
    return client.post("/api/v1/lawyers/match", headers=auth("citizen"), json={"case": case, **extra})


def test_matching_needs_sign_in(client: TestClient) -> None:
    resp = client.post("/api/v1/lawyers/match", json={"case": {"practice_area": "Criminal"}})
    assert resp.status_code in (401, 403)


def test_a_case_gets_facts_and_reasons_never_a_score_or_private_fields(client: TestClient) -> None:
    resp = _match(client, {"practice_area": "bail for my brother", "state": "दिल्ली", "city": "New Delhi",
                           "language": "hi", "summary": "Brother arrested yesterday, needs bail."})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["case"] == {"practice_area": "Criminal", "sub_issue": "", "state": "Delhi", "city": "Delhi",
                            "forum": None, "language": "Hindi", "urgency": None}
    assert body["scope"] == "city"
    [advocate] = body["advocates"]
    assert advocate["id"] == PRIYA and advocate["location_match"] == "city"
    assert {r["kind"] for r in advocate["reasons"]} == {"area", "location", "language"}
    assert "handles Criminal" in advocate["reasons_text"]
    for private in ("pincode", "user_id", "verification_data", "rating", "rating_count", "match_score",
                    "ai_recommended"):
        assert private not in advocate


def test_nobody_in_the_state_shows_advocates_elsewhere_labelled_and_no_area_means_no_one(client: TestClient) -> None:
    elsewhere = _match(client, {"practice_area": "Criminal", "state": "Kerala"}).json()
    assert elsewhere["scope"] == "other"
    assert elsewhere["advocates"][0]["location_match"] == "other"
    assert "not in your area" in elsewhere["advocates"][0]["reasons_text"]
    nobody = _match(client, {"practice_area": "Tax", "state": "Delhi"}).json()
    assert nobody == {**nobody, "scope": "none", "advocates": []}


def test_the_quote_makes_the_first_consultation_free(client: TestClient) -> None:
    def quote():
        resp = client.get(f"/api/v1/appointments/quote?lawyer_id={PRIYA}", headers=auth("citizen"))
        assert resp.status_code == 200, resp.text
        return resp.json()

    first = quote()
    assert first == {**first, "fee": 4500.0, "first_free": True, "amount_due": 0.0}
    book(client)
    again = quote()
    assert again == {**again, "first_free": False, "amount_due": 4500.0}
    assert client.get(f"/api/v1/appointments/quote?lawyer_id={PRIYA}", headers=auth("advocate")).status_code == 403


def test_a_booking_is_not_created_when_the_payment_fails(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    book(client)  # the free first consultation never touches billing

    async def billing_down(**_):
        raise RuntimeError("billing unreachable")

    monkeypatch.setattr(api._billing, "deduct_for_booking", billing_down)
    resp = client.post(
        "/api/v1/appointments",
        headers=auth("citizen"),
        json={"lawyer_id": PRIYA, "date": "2099-01-01", "time_slot": "10:00 AM",
              "matter_summary": "Follow-up on the bail matter.", "source": "ai_match", "citizen_name": "Aarav"},
    )
    assert resp.status_code == 503
    assert "nothing was booked" in resp.json()["detail"]
    rows = client.get("/api/v1/appointments", headers=auth("citizen")).json()
    assert len(rows) == 1  # only the free one — the failed booking was rolled back
