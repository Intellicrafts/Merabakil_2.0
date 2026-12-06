"""Agent tool: propose_booking — puts a booking card on the user's screen.

Saarthi never books or charges. It prepares the booking (advocate, date and
time, the fee this client would pay, a short summary) and the client confirms
it on screen; the app then books it through the normal booking call.
"""

from __future__ import annotations

import logging
import re
from typing import Annotated

import httpx
from langchain_core.messages import ToolMessage
from langchain_core.tools import InjectedToolCallId, tool
from langgraph.prebuilt import InjectedState
from langgraph.types import Command

from legalos_orchestrator.agent.registry import get_registry

logger = logging.getLogger(__name__)

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def fee_words(quote: dict) -> str:
    if quote.get("first_free"):
        return "free (their first consultation on BoloVakil)"
    return f"₹{float(quote.get('amount_due') or 0):,.0f}"


def build_book_appointment_tool(marketplace_base_url: str):
    """Factory that closes over the marketplace service URL."""

    @tool(parse_docstring=True)
    async def propose_booking(
        lawyer_id: str,
        date: str,
        time_slot: str,
        matter_summary: str,
        citizen_name: str = "",
        state: Annotated[dict, InjectedState] = None,
        tool_call_id: Annotated[str, InjectedToolCallId] = None,
    ) -> Command:
        """Show the user a booking card for a consultation; they confirm it on screen.

        Use after the user has chosen an advocate from find_advocates and said whether they want to
        talk now or at a specific date and time. This does NOT book or charge anything.

        Args:
            lawyer_id: The booking_id of an advocate shown in this conversation, copied exactly.
            date: Consultation date in YYYY-MM-DD format (today's date is in the session context).
            time_slot: "Immediate" if the user wants to talk right now, otherwise a time like "10:00 AM". Never assume it.
            matter_summary: One or two sentences about the matter, without names (at least 10 characters).
            citizen_name: The user's name if they mentioned it; otherwise empty.
        """
        registry = get_registry(state)
        token: str = (state or {}).get("user_token") or ""

        def _reply(content: str) -> Command:
            return Command(update={"messages": [ToolMessage(content=content, tool_call_id=tool_call_id)]})

        if not token:
            return _reply("The user is not signed in, so no booking can be prepared.")
        shown = registry.lawyer_ids() | set((state or {}).get("known_advocate_ids") or [])
        if lawyer_id not in shown:
            return _reply(
                "That advocate wasn't shown in this conversation. Use find_advocates first and copy the "
                "booking_id exactly; never guess one."
            )
        if not _DATE.match(date or "") or not (time_slot or "").strip() or len((matter_summary or "").strip()) < 10:
            return _reply("Ask the user for the date and time they want, and summarise the matter in a sentence.")

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    f"{marketplace_base_url}/api/v1/appointments/quote",
                    params={"lawyer_id": lawyer_id},
                    headers={"Authorization": f"Bearer {token}"},
                )
                resp.raise_for_status()
                quote = resp.json()
        except Exception as exc:
            logger.warning("propose_booking_quote_failed error=%s", type(exc).__name__)
            return _reply("Booking isn't available for this advocate right now. Offer to show other advocates.")

        registry.booking_proposal = {
            "lawyer_id": lawyer_id,
            "lawyer_name": quote.get("lawyer_name") or "",
            "date": date,
            "time_slot": time_slot.strip(),
            "matter_summary": matter_summary.strip()[:500],
            "citizen_name": (citizen_name or "").strip()[:120],
            "fee": quote.get("fee"),
            "first_free": bool(quote.get("first_free")),
            "amount_due": quote.get("amount_due"),
        }
        return _reply(
            f"A booking card is now on the user's screen: {quote.get('lawyer_name', 'the advocate')}, {date} at "
            f"{time_slot}, {fee_words(quote)}. Nothing is booked or charged until they tap Confirm on the card. "
            "Ask them to check the details and tap Confirm, or Change to edit them. Do not say it is booked."
        )

    return propose_booking
