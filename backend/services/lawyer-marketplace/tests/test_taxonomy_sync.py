"""The practice-area and court lists are the same in the backend and the frontend."""

from __future__ import annotations

import re
from pathlib import Path

from app.application.taxonomy import COURTS, HIGH_COURTS, PRACTICE_AREAS

FRONTEND = Path(__file__).resolve().parents[4] / "frontend" / "src" / "lib" / "legal-taxonomy.ts"


def _array(source: str, name: str) -> list[str]:
    body = re.search(rf"export const {name} = \[(.*?)\] as const;", source, re.S)
    assert body, name
    return re.findall(r'"([^"]+)"', body.group(1))


def test_frontend_and_backend_lists_match() -> None:
    source = FRONTEND.read_text(encoding="utf-8")
    assert _array(source, "PRACTICE_AREAS") == list(PRACTICE_AREAS)
    assert _array(source, "HIGH_COURTS") == list(HIGH_COURTS)
    assert len(COURTS) == len(HIGH_COURTS) + 4  # Supreme Court + district, consumer, tribunals
