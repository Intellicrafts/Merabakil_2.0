"""Match a client's case to advocates — neutral, factual and explainable.

Who can be shown: verified advocates with a consultation fee who practise the
case's area (or, when nobody in the client's state does, a closely related
area) and serve the client's location.

Ordering uses only facts about fit, in this order: practice-area match,
location (same city → same state → elsewhere), the forum, the client's
language, and how closely the case description matches the advocate's
profile. Ratings, fees, experience and payment never affect the order.
Advocates who fit equally well are shuffled with a per-conversation seed, so
one client sees a stable order while nobody is always first.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from typing import Any, Iterable

from app.application.taxonomy import (
    AREA_FALLBACKS,
    FORUMS,
    SUPREME_COURT,
    court_for_forum,
    high_courts_for_state,
    normalize_city,
    normalize_language,
    normalize_practice_area,
    normalize_state,
    state_for_city,
)

SUMMARY_MAX = 300


@dataclass(frozen=True)
class CaseFacts:
    """The client's case, normalised to the shared vocabulary."""

    practice_area: str | None = None
    sub_issue: str = ""
    state: str | None = None
    city: str | None = None
    forum: str | None = None
    language: str | None = None
    urgency: str | None = None
    summary: str = ""


def case_facts(
    *,
    practice_area: str | None = None,
    sub_issue: str | None = None,
    state: str | None = None,
    city: str | None = None,
    forum: str | None = None,
    language: str | None = None,
    urgency: str | None = None,
    summary: str | None = None,
) -> CaseFacts:
    city_n = normalize_city(city)
    state_n = normalize_state(state) or state_for_city(city_n)
    area = normalize_practice_area(practice_area) or normalize_practice_area(
        " ".join(filter(None, [sub_issue, summary]))
    )
    return CaseFacts(
        practice_area=area,
        sub_issue=(sub_issue or "").strip()[:120],
        state=state_n,
        city=city_n,
        forum=forum if forum in FORUMS else None,
        language=normalize_language(language),
        urgency=urgency if urgency in ("immediate", "soon", "normal") else None,
        summary=(summary or "").strip()[:SUMMARY_MAX],
    )


@dataclass
class AdvocateMatch:
    lawyer: Any
    area: str | None
    area_exact: bool
    location: str  # "city" | "state" | "other" | "unknown"
    court: str | None
    language: str | None
    reasons: list[dict] = field(default_factory=list)


def _areas(lawyer: Any) -> set[str]:
    return {normalize_practice_area(a) or a for a in (getattr(lawyer, "practice_areas", None) or [])}


def _courts(lawyer: Any) -> set[str]:
    return set(getattr(lawyer, "jurisdictions", None) or [])


def _languages(lawyer: Any) -> set[str]:
    out: set[str] = set()
    for raw in getattr(lawyer, "languages", None) or []:
        lang = normalize_language(raw)
        if lang:
            out.add(lang)
    return out


def _lawyer_state(lawyer: Any) -> str | None:
    return normalize_state(getattr(lawyer, "location_state", None)) or state_for_city(getattr(lawyer, "city", None))


def _eligible(lawyer: Any) -> bool:
    return bool(
        getattr(lawyer, "is_verified", False)
        and (getattr(lawyer, "hourly_rate", None) or 0) > 0
        and getattr(lawyer, "user_id", None)
    )


def _location(lawyer: Any, case: CaseFacts) -> str:
    """Where the advocate sits relative to the client: city, state, other or unknown."""
    if not case.state:
        return "unknown"
    if case.city and normalize_city(getattr(lawyer, "city", None)) == case.city:
        return "city"
    if _lawyer_state(lawyer) == case.state:
        return "state"
    courts = _courts(lawyer)
    # Serves the client's state at its High Court, or the case is for the Supreme Court.
    if case.forum == "high_court" and courts & set(high_courts_for_state(case.state)):
        return "state"
    if case.forum == "supreme_court" and SUPREME_COURT in courts:
        return "state"
    return "other"


def _seeded(seed: str, lawyer_id: Any) -> int:
    return int(hashlib.sha256(f"{seed}|{lawyer_id}".encode()).hexdigest()[:12], 16)


def match_advocates(
    lawyers: Iterable[Any],
    case: CaseFacts,
    *,
    seed: str,
    limit: int = 3,
    semantic_order: list[str] | None = None,
) -> list[AdvocateMatch]:
    """Advocates for this case, best fit first. Empty when nobody qualifies."""
    pool = [l for l in lawyers if _eligible(l)]
    if case.practice_area:
        fallbacks = set(AREA_FALLBACKS.get(case.practice_area, ()))
        exact = [l for l in pool if case.practice_area in _areas(l)]
        related = [l for l in pool if l not in exact and _areas(l) & fallbacks]
    else:
        exact, related = pool, []

    def in_state(group: list[Any]) -> list[Any]:
        return [l for l in group if _location(l, case) in ("city", "state")]

    tiers: list[tuple[list[Any], bool]]
    if case.state:
        chosen = [(in_state(exact), True), (in_state(related), False)]
        if not any(group for group, _ in chosen):
            # Nobody in the client's state: show advocates elsewhere, clearly labelled.
            chosen = [(exact, True)]
        tiers = chosen
    else:
        tiers = [(exact, True), (related, False)]

    courts_for_case = set(court_for_forum(case.forum, case.state))
    candidate_ids = {str(l.id) for group, _ in tiers for l in group}
    # Closeness of the description, in two coarse bands (top third vs the rest)
    # among these candidates, so small score noise never decides the order.
    ranked = [lid for lid in (semantic_order or []) if lid in candidate_ids]
    close = set(ranked[: max(1, len(ranked) // 3)]) if ranked else set()

    def relevance(lawyer: Any, tier: int) -> tuple:
        loc_rank = {"city": 0, "state": 1, "unknown": 1, "other": 2}[_location(lawyer, case)]
        forum_rank = 0 if not courts_for_case or _courts(lawyer) & courts_for_case else 1
        lang_rank = 0 if not case.language or case.language in _languages(lawyer) else 1
        band = 0 if not ranked or str(lawyer.id) in close else 1
        return (tier, loc_rank, forum_rank, lang_rank, band, _seeded(seed, lawyer.id))

    ordered: list[tuple[tuple, Any, bool]] = []
    for tier, (group, is_exact) in enumerate(tiers):
        for lawyer in group:
            ordered.append((relevance(lawyer, tier), lawyer, is_exact))
    ordered.sort(key=lambda item: item[0])

    matches: list[AdvocateMatch] = []
    for _, lawyer, is_exact in ordered[:limit]:
        matches.append(_explain(lawyer, case, is_exact, courts_for_case))
    return matches


def _explain(lawyer: Any, case: CaseFacts, is_exact: bool, courts_for_case: set[str]) -> AdvocateMatch:
    areas = _areas(lawyer)
    if not case.practice_area:
        area = None  # the case type isn't known, so don't claim an area fit
    elif is_exact:
        area = case.practice_area
    else:
        area = next((a for a in AREA_FALLBACKS.get(case.practice_area, ()) if a in areas), None)
    location = _location(lawyer, case)
    court = next(iter(sorted(_courts(lawyer) & courts_for_case)), None)
    language = case.language if case.language and case.language in _languages(lawyer) else None

    reasons: list[dict] = []
    if area:
        reasons.append({"kind": "area", "value": area, "level": "exact" if is_exact else "related"})
    place = getattr(lawyer, "city", None) or _lawyer_state(lawyer)
    if place:
        reasons.append({"kind": "location", "value": place, "level": location})
    if court:
        reasons.append({"kind": "court", "value": court, "level": None})
    if language:
        reasons.append({"kind": "language", "value": language, "level": None})
    return AdvocateMatch(lawyer, area, is_exact, location, court, language, reasons)


def reasons_text(match: AdvocateMatch) -> str:
    """The reasons in plain English, for Saarthi to relay (the UI renders its own, translated)."""
    parts: list[str] = []
    for r in match.reasons:
        if r["kind"] == "area":
            parts.append(f"handles {r['value']}" if r["level"] == "exact" else f"handles related matters ({r['value']})")
        elif r["kind"] == "location":
            parts.append(
                {"city": f"office in {r['value']}", "state": f"practises in your state ({r['value']})",
                 "other": f"not in your area — practises in {r['value']}", "unknown": f"based in {r['value']}"}[
                    r["level"]
                ]
            )
        elif r["kind"] == "court":
            parts.append(f"appears in {r['value']}")
        elif r["kind"] == "language":
            parts.append(f"speaks {r['value']}")
    return "; ".join(parts)


def scope_of(matches: list[AdvocateMatch]) -> str:
    """The closest location among the results — drives the "nobody nearby" message."""
    if not matches:
        return "none"
    for level in ("city", "state", "unknown", "other"):
        if any(m.location == level for m in matches):
            return level
    return "other"
