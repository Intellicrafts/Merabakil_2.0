/**
 * Advocate matches from Saarthi — reasons in the user's language, and the
 * conversions the profile drawer and booking dialog need. No React here.
 */
import { courtLabel, languageLabel, practiceAreaLabel } from "@/lib/legal-taxonomy";
import type { RankedLawyer } from "@/lib/marketplace-store";
import type {
  AdvocateMatch,
  AdvocateMatchResult,
  LawyerMatchResult,
  MatchedCase,
  MatchReason,
  MatchScope,
} from "@/lib/types";

type Translate = (key: string) => string;

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");

/** One reason in plain words: "Office in Gurugram", "Speaks Hindi". */
export function reasonLabel(reason: MatchReason, t: Translate, lang: string): string {
  switch (reason.kind) {
    case "area":
      return fill(t(reason.level === "related" ? "chat.reasonAreaRelated" : "chat.reasonArea"), {
        value: practiceAreaLabel(reason.value, lang),
      });
    case "location": {
      const key = {
        city: "chat.reasonCity",
        state: "chat.reasonState",
        other: "chat.reasonOther",
      }[reason.level ?? ""] ?? "chat.reasonUnknown";
      return fill(t(key), { value: reason.value });
    }
    case "court":
      return fill(t("chat.reasonCourt"), { value: courtLabel(reason.value, lang) });
    case "language":
      return fill(t("chat.reasonLanguage"), { value: languageLabel(reason.value, lang) });
    default:
      return reason.value;
  }
}

/** "Tenancy · Gurugram, Haryana · Hindi" — what the advocates were matched for. */
export function caseSummaryParts(matched: MatchedCase | null | undefined, lang: string): string[] {
  if (!matched) return [];
  const parts: string[] = [];
  if (matched.practice_area) parts.push(practiceAreaLabel(matched.practice_area, lang));
  const place = [matched.city, matched.state].filter(Boolean).join(", ");
  if (place) parts.push(place);
  if (matched.language) parts.push(languageLabel(matched.language, lang));
  return parts;
}

export function scopeNoticeKey(scope: MatchScope | null | undefined): string | null {
  if (scope === "other") return "chat.matchScopeOther";
  if (scope === "unknown") return "chat.matchScopeUnknown";
  if (scope === "none") return "chat.matchNone";
  return null;
}

/** The shape the profile drawer and booking dialog use. */
export function toProfile(advocate: AdvocateMatch): RankedLawyer {
  return {
    id: advocate.id,
    slug: advocate.slug ?? undefined,
    full_name: advocate.full_name,
    bar_council_id: advocate.bar_council_id ?? "",
    practice_areas: advocate.practice_areas,
    city: advocate.city || advocate.location_state || "",
    jurisdictions: advocate.jurisdictions,
    languages: advocate.languages,
    years_experience: advocate.years_experience,
    rating: 0,
    review_count: 0,
    verified: advocate.is_verified,
    hourly_rate_inr: advocate.hourly_rate,
    bio: advocate.bio,
    photo_url: advocate.photo_url ?? null,
    match_score: 0,
    ai_recommended: false,
  };
}

/** Lawyers saved in older conversations (before reasons existed) still render — just without reasons. */
function fromLegacy(lawyer: LawyerMatchResult): AdvocateMatch {
  return {
    id: lawyer.id,
    slug: lawyer.slug ?? null,
    full_name: lawyer.full_name,
    bar_council_id: lawyer.bar_council_id,
    practice_areas: lawyer.practice_areas ?? [],
    jurisdictions: lawyer.jurisdictions ?? [],
    city: lawyer.city ?? "",
    location_state: lawyer.location_state ?? "",
    languages: lawyer.languages ?? [],
    years_experience: lawyer.years_experience ?? 0,
    hourly_rate: lawyer.hourly_rate,
    is_verified: lawyer.is_verified,
    photo_url: null,
    bio: "",
    location_match: "unknown",
    reasons: [],
    reasons_text: "",
  };
}

/** Matches from a chat answer's payload (new or older shape). A search that found nobody still has its case. */
export function matchesFromPayload(payload: Record<string, unknown> | null | undefined): AdvocateMatchResult | null {
  const lawyers = (payload?.lawyers ?? []) as Array<AdvocateMatch | LawyerMatchResult>;
  if (!lawyers.length && !payload?.case) return null;
  const advocates = lawyers.map((l) => ("reasons" in l ? (l as AdvocateMatch) : fromLegacy(l as LawyerMatchResult)));
  return {
    case: (payload?.case as MatchedCase | undefined) ?? {
      practice_area: null,
      sub_issue: "",
      state: null,
      city: null,
      forum: null,
      language: null,
      urgency: null,
    },
    scope: ((payload?.match_scope as MatchScope | undefined) ?? "unknown") as MatchScope,
    advocates,
  };
}

export function formatRupees(amount: number | null | undefined): string {
  return `₹${Math.round(Number(amount ?? 0)).toLocaleString("en-IN")}`;
}
