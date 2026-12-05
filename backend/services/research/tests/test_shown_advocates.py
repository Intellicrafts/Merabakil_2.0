"""Advocates shown in a conversation are remembered apart from the answer text."""

from __future__ import annotations

import asyncio

from app.infrastructure.memory.shown_advocates import ShownAdvocates


class FakeRedis:
    def __init__(self) -> None:
        self.data: dict[str, str] = {}
        self.ttl: dict[str, int] = {}

    async def get(self, key):
        return self.data.get(key)

    async def set(self, key, value, ex=None):
        self.data[key], self.ttl[key] = value, ex


def test_shown_advocates_are_merged_capped_and_expire_with_the_session() -> None:
    store = ShownAdvocates(FakeRedis(), ttl=7200)

    async def run():
        first = [{"id": f"a{i}", "full_name": f"Adv {i}", "reasons_text": "handles Property", "bio": "x"} for i in range(8)]
        await store.add("s1", first)
        kept = await store.add("s1", [{"id": "a2", "full_name": "Adv 2"}, *({"id": f"b{i}"} for i in range(5))])
        return kept, await store.get("s1"), await store.get("other"), store._redis.ttl

    kept, again, other, ttl = asyncio.run(run())
    assert len(kept) == 10 and kept == again and other == []
    assert [a["id"] for a in kept][-6:] == ["a2", "b0", "b1", "b2", "b3", "b4"]  # re-shown moves last
    assert "bio" not in kept[0]  # only the facts needed later — never advocate-written text
    assert ttl == {"research:session:s1:advocates": 7200}


def test_no_session_or_no_redis_is_harmless() -> None:
    assert asyncio.run(ShownAdvocates(None).get("s1")) == []
    assert asyncio.run(ShownAdvocates(FakeRedis()).add(None, [{"id": "a"}])) == []
