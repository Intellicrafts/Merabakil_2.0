"""Case → advocate matching: neutral, factual and explainable."""

from __future__ import annotations

import uuid
from types import SimpleNamespace

from app.application.case_matching import case_facts, match_advocates, reasons_text, scope_of
from app.application.taxonomy import normalize_practice_area


def adv(name, *, areas=("Property",), city="Gurugram", state="Haryana", courts=("District & sessions courts",),
        languages=("English", "Hindi"), verified=True, fee=1500, rating=0, years=5, user=True):
    return SimpleNamespace(
        id=uuid.uuid5(uuid.NAMESPACE_DNS, name), full_name=name, practice_areas=list(areas), city=city,
        location_state=state, jurisdictions=list(courts), languages=list(languages), is_verified=verified,
        hourly_rate=fee, rating=rating, years_experience=years, user_id=uuid.uuid4() if user else None,
    )


TENANCY_GURUGRAM = case_facts(practice_area="Property", sub_issue="security deposit", state="Haryana",
                              city="Gurgaon", forum="district", language="hi")


def names(matches):
    return [m.lawyer.full_name for m in matches]


def test_the_case_is_normalised_from_everyday_words():
    c = case_facts(practice_area="landlord not returning deposit", city="गुरुग्राम", language="हिंदी", forum="x")
    assert (c.practice_area, c.city, c.state, c.language, c.forum) == ("Property", "Gurugram", "Haryana", "Hindi", None)
    assert normalize_practice_area("cheque bounce") == "Banking & money recovery"
    assert normalize_practice_area("my current salary") == "Labour"  # "rent" inside "current" doesn't count


def test_only_verified_advocates_with_a_fee_and_an_account_who_practise_the_area_are_shown():
    pool = [adv("A"), adv("Unverified", verified=False), adv("No fee", fee=0), adv("No account", user=False),
            adv("Criminal only", areas=("Criminal",))]
    assert names(match_advocates(pool, TENANCY_GURUGRAM, seed="s", limit=5)) == ["A"]


def test_same_city_comes_before_same_state_and_other_states_are_left_out():
    pool = [adv("Ambala", city="Ambala"), adv("Gurugram"), adv("Mumbai", city="Mumbai", state="Maharashtra")]
    matches = match_advocates(pool, TENANCY_GURUGRAM, seed="s", limit=5)
    assert names(matches) == ["Gurugram", "Ambala"]
    assert [m.location for m in matches] == ["city", "state"]


def test_forum_then_language_decide_among_the_same_place():
    pool = [
        adv("HC only", courts=("Punjab and Haryana High Court",), languages=("Hindi",)),
        adv("District, English", languages=("English",)),
        adv("District, Hindi", languages=("Hindi",)),
    ]
    assert names(match_advocates(pool, TENANCY_GURUGRAM, seed="s", limit=5)) == [
        "District, Hindi", "District, English", "HC only",
    ]


def test_ratings_fees_and_experience_never_change_the_order():
    a = adv("A", rating=4.9, fee=9000, years=30)
    b = adv("B", rating=0, fee=500, years=1)
    for seed in ("one", "two", "three", "four", "five", "six"):
        plain = names(match_advocates([adv("A"), adv("B")], TENANCY_GURUGRAM, seed=seed))
        assert names(match_advocates([a, b], TENANCY_GURUGRAM, seed=seed)) == plain


def test_equal_fits_are_shuffled_per_conversation_but_stable_within_one():
    pool = [adv(f"Adv {i}") for i in range(4)]
    first = names(match_advocates(pool, TENANCY_GURUGRAM, seed="conversation-1", limit=4))
    assert names(match_advocates(pool, TENANCY_GURUGRAM, seed="conversation-1", limit=4)) == first
    leaders = {names(match_advocates(pool, TENANCY_GURUGRAM, seed=f"c{i}", limit=4))[0] for i in range(40)}
    assert len(leaders) > 1  # nobody is always first


def test_related_areas_only_when_nobody_in_the_state_handles_the_exact_area():
    cyber = case_facts(practice_area="UPI fraud", state="Haryana", city="Gurugram")
    pool = [adv("Criminal", areas=("Criminal",)), adv("Cyber Mumbai", areas=("Cyber crime & online fraud",),
                                                      city="Mumbai", state="Maharashtra")]
    matches = match_advocates(pool, cyber, seed="s")
    assert names(matches) == ["Criminal"]
    assert matches[0].reasons[0] == {"kind": "area", "value": "Criminal", "level": "related"}
    # Once someone in the state handles cyber fraud, they come first.
    pool.append(adv("Cyber Gurugram", areas=("Cyber crime & online fraud",)))
    assert names(match_advocates(pool, cyber, seed="s"))[0] == "Cyber Gurugram"


def test_advocates_elsewhere_only_when_nobody_in_the_state_and_they_are_labelled():
    pool = [adv("Mumbai", city="Mumbai", state="Maharashtra")]
    matches = match_advocates(pool, TENANCY_GURUGRAM, seed="s")
    assert names(matches) == ["Mumbai"] and matches[0].location == "other"
    assert scope_of(matches) == "other"
    assert "not in your area" in reasons_text(matches[0])
    assert scope_of(match_advocates([], TENANCY_GURUGRAM, seed="s")) == "none"


def test_a_high_court_matter_counts_advocates_who_appear_at_that_states_high_court():
    hc_case = case_facts(practice_area="Property", state="Haryana", forum="high_court")
    pool = [adv("Chandigarh HC", city="Chandigarh", state="Chandigarh", courts=("Punjab and Haryana High Court",))]
    matches = match_advocates(pool, hc_case, seed="s")
    assert names(matches) == ["Chandigarh HC"] and matches[0].location == "state"


def test_without_a_location_everyone_who_practises_the_area_qualifies():
    unknown = case_facts(practice_area="Property")
    pool = [adv("Gurugram"), adv("Mumbai", city="Mumbai", state="Maharashtra")]
    matches = match_advocates(pool, unknown, seed="s", limit=5)
    assert sorted(names(matches)) == ["Gurugram", "Mumbai"]
    assert {m.location for m in matches} == {"unknown"}


def test_reasons_are_facts_only():
    m = match_advocates([adv("A")], TENANCY_GURUGRAM, seed="s")[0]
    assert m.reasons == [
        {"kind": "area", "value": "Property", "level": "exact"},
        {"kind": "location", "value": "Gurugram", "level": "city"},
        {"kind": "court", "value": "District & sessions courts", "level": None},
        {"kind": "language", "value": "Hindi", "level": None},
    ]
    text = reasons_text(m)
    assert text == "handles Property; office in Gurugram; appears in District & sessions courts; speaks Hindi"
    for word in ("best", "top", "recommend", "%"):
        assert word not in text.lower()


def test_closer_descriptions_come_first_among_equal_fits():
    pool = [adv(f"Adv {i}") for i in range(6)]
    order = [str(pool[5].id), str(pool[4].id)]
    for seed in ("a", "b", "c"):
        first_two = names(match_advocates(pool, TENANCY_GURUGRAM, seed=seed, limit=6, semantic_order=order))[:2]
        assert "Adv 5" in first_two
