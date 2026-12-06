"""Agent tool: find_advocates — advocates who fit the user's case, from the conversation.

Saarthi fills a case profile (practice area, place, forum, language, urgency, a
neutral summary) and the marketplace returns verified advocates with the factual
reasons they fit. No score, no ranking claims — and no advocate-written text
reaches the model, only structured facts.
"""

from __future__ import annotations

import logging
from typing import Annotated

import httpx
from langchain_core.messages import ToolMessage
from langchain_core.tools import InjectedToolCallId, tool
from langgraph.prebuilt import InjectedState
from langgraph.types import Command

from legalos_orchestrator.agent.registry import get_registry

logger = logging.getLogger(__name__)

PRACTICE_AREAS = (
    "Criminal, Property, Family, Labour, Consumer, Cyber crime & online fraud, Banking & money "
    "recovery, Civil disputes, Motor accident claims, Service matters, Corporate, Tax, "
    "Intellectual Property, Constitutional"
)

_NEUTRAL = (
    "Present them neutrally in this order, with these reasons only. Never call anyone best, top, "
    "most experienced or recommended, and never compare them. Say BoloVakil shows advocates whose "
    "details match the case and does not rank or endorse anyone. The user sees them as cards with "
    "Profile and Book. To book, use propose_booking — it only shows a booking card; nothing is "
    "booked until the user taps Confirm."
)


def format_fee(advocate: dict) -> str:
    rate = advocate.get("hourly_rate")
    return f"₹{float(rate):,.0f} per consultation" if rate else "fee not listed"


def advocate_line(i: int, advocate: dict) -> str:
    """One line per advocate — also reused to remind the model in later turns."""
    reasons = advocate.get("reasons_text") or ", ".join(advocate.get("practice_areas") or [])
    return (
        f"[ADVOCATE-{i}] {advocate.get('full_name', '')} (booking_id: {advocate.get('id', '')}) — "
        f"{reasons} — fee: {format_fee(advocate)}"
    )


def _place(case: dict) -> str:
    return ", ".join(p for p in (case.get("city"), case.get("state")) if p) or "India"


def format_matches(result: dict) -> str:
    case = result.get("case") or {}
    advocates = result.get("advocates") or []
    scope = result.get("scope") or "none"
    area = case.get("practice_area") or "this kind of matter"
    if not advocates:
        return (
            f"No verified advocate on BoloVakil handles {area} in {_place(case)} yet. Tell the user this "
            "plainly and suggest free legal aid (NALSA helpline 15100 or the District Legal Services "
            "Authority) or the State Bar Council. Do not name any advocate."
        )
    header = {
        "city": f"Advocates on BoloVakil who handle {area} in {_place(case)}:",
        "state": f"Advocates on BoloVakil who handle {area} in {case.get('state') or _place(case)}:",
        "other": (
            f"Nobody in {case.get('state') or 'the user’s state'} handles {area} on BoloVakil yet. These "
            "advocates are elsewhere — say clearly that they are not in the user's area:"
        ),
        "unknown": (
            "The user's location isn't known, so these advocates are from anywhere in India — say so and "
            "offer to narrow it down if they share their city:"
        ),
    }.get(scope, "Advocates on BoloVakil for this matter:")
    lines = [header, *(advocate_line(i, a) for i, a in enumerate(advocates, 1)), _NEUTRAL]
    return "\n".join(lines)


def build_lawyer_tool(marketplace_base_url: str):
    """Factory that closes over the marketplace service URL."""

    @tool(parse_docstring=True)
    async def find_advocates(
        practice_area: str,
        state_name: str = "",
        city: str = "",
        forum: str = "",
        language: str = "",
        urgency: str = "",
        sub_issue: str = "",
        case_summary: str = "",
        state: Annotated[dict, InjectedState] = None,
        tool_call_id: Annotated[str, InjectedToolCallId] = None,
    ) -> Command:
        """Find verified advocates on BoloVakil who handle this kind of case where the user is.

        Call ONLY when the matter needs an advocate (arrest or bail, a legal notice, a court case, a
        dispute likely to go to court) or the user asks for one. If you don't yet know the state and
        city where the matter is, ask the user first instead of calling this.

        Args:
            practice_area: The closest of: Criminal, Property, Family, Labour, Consumer, Cyber crime & online fraud, Banking & money recovery, Civil disputes, Motor accident claims, Service matters, Corporate, Tax, Intellectual Property, Constitutional.
            state_name: The Indian state or union territory where the matter is, e.g. "Haryana". Empty only if the user won't say.
            city: The city or district, e.g. "Gurugram". Empty if unknown.
            forum: Where it is or will be heard: district, high_court, supreme_court, consumer, tribunal or police. Empty if unclear.
            language: The language the user writes in or asked for, e.g. "Hindi".
            urgency: immediate (arrest, a hearing today or tomorrow), soon, or normal.
            sub_issue: A few words, e.g. "security deposit not returned".
            case_summary: One or two neutral sentences about the matter, without any names.
        """
        registry = get_registry(state)
        token = (state or {}).get("user_token") or ""
        body = {
            "case": {
                "practice_area": practice_area, "state": state_name or None, "city": city or None,
                "forum": forum or None, "language": language or None, "urgency": urgency or None,
                "sub_issue": sub_issue or None, "summary": case_summary or None,
            },
            "seed": (state or {}).get("session_id") or None,
            "limit": 3,
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    f"{marketplace_base_url}/api/v1/lawyers/match",
                    json=body,
                    headers={"Authorization": f"Bearer {token}"} if token else {},
                )
                resp.raise_for_status()
                result = resp.json()
        except Exception as exc:
            logger.warning("find_advocates_failed error=%s", type(exc).__name__)
            content = (
                "The advocate directory is unavailable right now. Tell the user to try again in a few "
                "minutes. Do not say that no advocate matches, and do not name anyone."
            )
            return Command(update={"messages": [ToolMessage(content=content, tool_call_id=tool_call_id)]})

        registry.add_lawyers(result.get("advocates") or [])
        registry.case = result.get("case")
        registry.match_scope = result.get("scope")
        return Command(
            update={"messages": [ToolMessage(content=format_matches(result), tool_call_id=tool_call_id)]}
        )

    return find_advocates
