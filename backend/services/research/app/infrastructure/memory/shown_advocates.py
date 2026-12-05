"""Advocates shown to a client in a conversation — so "book the second one" works later.

Kept per (owner-scoped) session in Redis, next to the chat history and with the
same expiry, instead of being appended to answer text (which was cut off on long
answers and could leak into long-term memory). Shared by text chat and voice.
"""

from __future__ import annotations

import json
import logging

logger = logging.getLogger(__name__)

_KEY = "research:session:{}:advocates"
_MAX = 10
_FIELDS = ("id", "full_name", "reasons_text", "hourly_rate", "practice_areas")


class ShownAdvocates:
    def __init__(self, redis_client, *, ttl: int = 7200) -> None:
        self._redis = redis_client
        self._ttl = ttl

    async def get(self, session_id: str | None) -> list[dict]:
        if not session_id or not self._redis:
            return []
        try:
            raw = await self._redis.get(_KEY.format(session_id))
            return json.loads(raw) if raw else []
        except Exception as exc:
            logger.warning("shown_advocates_get_failed error=%s", type(exc).__name__)
            return []

    async def add(self, session_id: str | None, advocates: list[dict]) -> list[dict]:
        if not session_id or not self._redis or not advocates:
            return await self.get(session_id)
        merged = {a["id"]: a for a in await self.get(session_id) if a.get("id")}
        for advocate in advocates:
            if advocate.get("id"):
                merged.pop(str(advocate["id"]), None)  # re-shown: move to the end
                merged[str(advocate["id"])] = {k: advocate.get(k) for k in _FIELDS}
        kept = list(merged.values())[-_MAX:]
        try:
            await self._redis.set(_KEY.format(session_id), json.dumps(kept), ex=self._ttl)
        except Exception as exc:
            logger.warning("shown_advocates_set_failed error=%s", type(exc).__name__)
        return kept
