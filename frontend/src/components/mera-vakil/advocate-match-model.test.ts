import { describe, expect, it } from "vitest";

import {
  caseSummaryParts,
  formatRupees,
  matchesFromPayload,
  reasonLabel,
  scopeNoticeKey,
  toProfile,
} from "@/components/mera-vakil/advocate-match-model";
import type { AdvocateMatch, MatchedCase } from "@/lib/types";

const STRINGS: Record<string, string> = {
  "chat.reasonArea": "Handles {value}",
  "chat.reasonAreaRelated": "Handles related matters ({value})",
  "chat.reasonCity": "Office in {value}",
  "chat.reasonState": "Practises in {value}",
  "chat.reasonOther": "Not in your area — practises in {value}",
  "chat.reasonUnknown": "Based in {value}",
  "chat.reasonCourt": "Appears in {value}",
  "chat.reasonLanguage": "Speaks {value}",
};
const t = (key: string) => STRINGS[key] ?? key;

const advocate: AdvocateMatch = {
  id: "lw-1",
  slug: "r-mehta",
  full_name: "R. Mehta",
  bar_council_id: "HR/123/2015",
  practice_areas: ["Property"],
  jurisdictions: ["District & sessions courts"],
  city: "Gurugram",
  location_state: "Haryana",
  languages: ["Hindi", "English"],
  years_experience: 9,
  hourly_rate: 1500,
  is_verified: true,
  bio: "",
  location_match: "city",
  reasons: [
    { kind: "area", value: "Property", level: "exact" },
    { kind: "location", value: "Gurugram", level: "city" },
  ],
  reasons_text: "handles Property; office in Gurugram",
};

const matched: MatchedCase = {
  practice_area: "Property",
  sub_issue: "deposit not returned",
  state: "Haryana",
  city: "Gurugram",
  forum: null,
  language: "Hindi",
  urgency: null,
};

describe("reasonLabel", () => {
  it("states each reason as a plain fact", () => {
    expect(reasonLabel({ kind: "area", value: "Property", level: "exact" }, t, "en")).toBe("Handles Property");
    expect(reasonLabel({ kind: "area", value: "Criminal", level: "related" }, t, "en")).toBe(
      "Handles related matters (Criminal)",
    );
    expect(reasonLabel({ kind: "location", value: "Gurugram", level: "city" }, t, "en")).toBe("Office in Gurugram");
    expect(reasonLabel({ kind: "location", value: "Haryana", level: "state" }, t, "en")).toBe("Practises in Haryana");
    expect(reasonLabel({ kind: "location", value: "Chandigarh", level: "other" }, t, "en")).toBe(
      "Not in your area — practises in Chandigarh",
    );
    expect(reasonLabel({ kind: "location", value: "Pune" }, t, "en")).toBe("Based in Pune");
    expect(reasonLabel({ kind: "language", value: "Hindi" }, t, "en")).toBe("Speaks Hindi");
  });

  it("uses Hindi names for areas, courts and languages", () => {
    expect(reasonLabel({ kind: "area", value: "Property", level: "exact" }, t, "hi")).toBe(
      "Handles प्रॉपर्टी और किराया",
    );
    expect(reasonLabel({ kind: "court", value: "Delhi High Court" }, t, "hi")).toBe("Appears in Delhi हाई कोर्ट");
    expect(reasonLabel({ kind: "language", value: "Hindi" }, t, "hi")).toBe("Speaks हिंदी");
  });
});

describe("caseSummaryParts", () => {
  it("lists case type, place and language", () => {
    expect(caseSummaryParts(matched, "en")).toEqual(["Property", "Gurugram, Haryana", "Hindi"]);
    expect(caseSummaryParts({ ...matched, city: null, language: null }, "en")).toEqual(["Property", "Haryana"]);
    expect(caseSummaryParts(null, "en")).toEqual([]);
  });
});

describe("scopeNoticeKey", () => {
  it("only explains results that aren't local", () => {
    expect(scopeNoticeKey("city")).toBeNull();
    expect(scopeNoticeKey("state")).toBeNull();
    expect(scopeNoticeKey("other")).toBe("chat.matchScopeOther");
    expect(scopeNoticeKey("unknown")).toBe("chat.matchScopeUnknown");
    expect(scopeNoticeKey("none")).toBe("chat.matchNone");
  });
});

describe("toProfile", () => {
  it("never carries a rating, score or recommended flag", () => {
    const profile = toProfile(advocate);
    expect(profile.rating).toBe(0);
    expect(profile.review_count).toBe(0);
    expect(profile.match_score).toBe(0);
    expect(profile.ai_recommended).toBe(false);
    expect(profile.hourly_rate_inr).toBe(1500);
    expect(profile.city).toBe("Gurugram");
  });

  it("falls back to the state when the city is missing", () => {
    expect(toProfile({ ...advocate, city: "" }).city).toBe("Haryana");
  });
});

describe("matchesFromPayload", () => {
  it("reads the case, scope and advocates", () => {
    const result = matchesFromPayload({ lawyers: [advocate], case: matched, match_scope: "city" });
    expect(result?.scope).toBe("city");
    expect(result?.case.practice_area).toBe("Property");
    expect(result?.advocates[0].reasons).toHaveLength(2);
  });

  it("still shows advocates saved by older conversations, without reasons or ratings", () => {
    const result = matchesFromPayload({
      lawyers: [
        {
          id: "lw-2",
          full_name: "S. Rao",
          bar_council_id: "KA/1/2010",
          practice_areas: ["Family"],
          hourly_rate: 2000,
          is_verified: true,
          rating: 4.8,
          match_score: 100,
          ai_recommended: true,
        },
      ],
    });
    expect(result?.scope).toBe("unknown");
    expect(result?.case.practice_area).toBeNull();
    expect(result?.advocates[0]).toMatchObject({ id: "lw-2", reasons: [], location_match: "unknown" });
    expect(result?.advocates[0]).not.toHaveProperty("rating");
    expect(result?.advocates[0]).not.toHaveProperty("ai_recommended");
  });

  it("keeps a search that found nobody, so the client can change the details", () => {
    const result = matchesFromPayload({ lawyers: [], case: matched, match_scope: "none" });
    expect(result?.scope).toBe("none");
    expect(result?.advocates).toEqual([]);
  });

  it("returns nothing when no search ran", () => {
    expect(matchesFromPayload({ lawyers: [] })).toBeNull();
    expect(matchesFromPayload({})).toBeNull();
    expect(matchesFromPayload(null)).toBeNull();
  });
});

describe("formatRupees", () => {
  it("formats Indian amounts", () => {
    expect(formatRupees(1500)).toBe("₹1,500");
    expect(formatRupees(150000)).toBe("₹1,50,000");
    expect(formatRupees(null)).toBe("₹0");
  });
});
