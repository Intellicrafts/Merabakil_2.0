"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Info, Loader2, SlidersHorizontal } from "lucide-react";

import {
  caseSummaryParts,
  formatRupees,
  reasonLabel,
  scopeNoticeKey,
  toProfile,
} from "@/components/mera-vakil/advocate-match-model";
import { BookingDialog } from "@/components/lawyer-marketplace/booking-dialog";
import { LawyerAvatar } from "@/components/lawyer-marketplace/lawyer-avatar";
import { LawyerProfileDrawer } from "@/components/lawyer-marketplace/lawyer-profile-drawer";
import { VerifiedBadge } from "@/components/lawyer-marketplace/verified-badge";
import { AnalyticsEvents, bucketCount, track } from "@/lib/analytics";
import { getStoredUser, matchAdvocates } from "@/lib/api";
import { FEATURES } from "@/lib/features";
import { useTranslation } from "@/lib/i18n";
import { INDIAN_STATES } from "@/lib/indian-states";
import { languageLabel, PRACTICE_AREAS, practiceAreaLabel } from "@/lib/legal-taxonomy";
import type { RankedLawyer } from "@/lib/marketplace-store";
import type { AdvocateMatchResult } from "@/lib/types";
import { cn } from "@/lib/utils";

const LANGUAGE_OPTIONS = ["English", "Hindi", "Marathi", "Punjabi", "Gujarati", "Bengali", "Tamil", "Telugu", "Kannada", "Malayalam", "Urdu", "Odia"];

/**
 * Advocates Saarthi matched to the client's case: facts and the reasons they
 * fit, in a neutral order — never a score, a ranking or "recommended".
 */
export function AdvocateMatchesPanel({
  initial,
  caseId,
  seed,
  fresh = false,
  entryPoint = "chat",
}: {
  initial: AdvocateMatchResult;
  caseId?: string | null;
  /** Keeps the order stable for this conversation when the details are changed. */
  seed?: string | null;
  /** True for an answer that just arrived (not one reloaded from history) — for analytics. */
  fresh?: boolean;
  entryPoint?: "chat" | "voice";
}) {
  const { t, lang } = useTranslation();
  const tr = t as (key: string) => string;
  const [result, setResult] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [profile, setProfile] = useState<RankedLawyer | null>(null);
  const [booking, setBooking] = useState<RankedLawyer | null>(null);
  const canBook = FEATURES.BOOKING && Boolean(getStoredUser()?.roles.includes("citizen"));
  const tracked = useRef(false);
  const titleId = useId();

  useEffect(() => {
    if (!fresh || tracked.current) return;
    tracked.current = true;
    track(AnalyticsEvents.AI_MATCH_COMPLETED, {
      entry_point: entryPoint,
      practice_area: initial.case.practice_area ?? "unknown",
      result_count_bucket: bucketCount(initial.advocates.length),
      best_location: initial.scope,
    });
  }, [fresh, entryPoint, initial]);

  const parts = caseSummaryParts(result.case, lang);
  const notice = scopeNoticeKey(result.advocates.length ? result.scope : "none");
  const place = [result.case.city, result.case.state].filter(Boolean).join(", ") || t("chat.yourArea");

  function select(index: number, action: "profile" | "book") {
    const advocate = result.advocates[index];
    track(AnalyticsEvents.AI_MATCH_LAWYER_SELECTED, {
      entry_point: entryPoint,
      position: index + 1,
      location_match: advocate.location_match,
      cta_type: action,
    });
    const asProfile = toProfile(advocate);
    if (action === "profile") setProfile(asProfile);
    else setBooking(asProfile);
  }

  return (
    <section className="space-y-3 pt-2" aria-labelledby={titleId}>
      <h3
        id={titleId}
        className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
      >
        {t("chat.advocatesTitle")}
      </h3>

      {parts.length > 0 && !editing ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
          <span className="text-muted-foreground">{t("chat.matchedFor")}:</span>
          <span className="font-medium text-foreground">{parts.join(" · ")}</span>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            {t("chat.changeMatch")}
          </button>
        </div>
      ) : null}

      {editing ? (
        <ChangeMatchForm
          initial={result}
          seed={seed}
          onCancel={() => setEditing(false)}
          onResult={(next) => {
            setResult(next);
            setEditing(false);
          }}
        />
      ) : null}

      {notice ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900 dark:bg-amber-900/20 dark:text-amber-200"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {tr(notice).replace("{place}", place)}
        </p>
      ) : null}

      {result.advocates.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {result.advocates.map((advocate, index) => (
            <li
              key={advocate.id}
              className="flex flex-col gap-3 rounded-2xl border border-black/[0.07] bg-white p-3.5 dark:border-white/[0.09] dark:bg-white/[0.03]"
            >
              <div className="flex items-start gap-3">
                <LawyerAvatar lawyer={advocate} className="h-10 w-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[13.5px] font-semibold leading-snug text-foreground">
                    <span className="truncate">{advocate.full_name}</span>
                    {advocate.is_verified ? <VerifiedBadge /> : null}
                  </p>
                  {advocate.reasons.length ? (
                    <ul className="mt-1 space-y-0.5 text-[12px] leading-snug text-muted-foreground">
                      {advocate.reasons.map((reason) => (
                        <li key={`${reason.kind}-${reason.value}`}>{reasonLabel(reason, tr, lang)}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[12px] text-muted-foreground">
                      {[practiceAreaLabel(advocate.practice_areas[0] ?? "", lang), advocate.city]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {advocate.hourly_rate ? (
                    <p className="mt-1.5 text-[12.5px] font-semibold text-foreground">
                      {formatRupees(advocate.hourly_rate)}{" "}
                      <span className="font-normal text-muted-foreground">{t("chat.perConsultation")}</span>
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => select(index, "profile")}
                  className="mp-btn-soft inline-flex h-9 flex-1 items-center justify-center rounded-xl text-[12.5px] font-semibold"
                >
                  {t("chat.viewProfile")}
                </button>
                {canBook ? (
                  <button
                    type="button"
                    onClick={() => select(index, "book")}
                    className="mp-btn-accent inline-flex h-9 flex-1 items-center justify-center rounded-xl text-[12.5px] font-semibold"
                  >
                    {t("chat.bookAdvocate")}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {result.advocates.length > 0 ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t("chat.matchNoteNeutral")}</p>
      ) : null}
      <Link
        href="/lawyer-marketplace"
        className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary underline-offset-2 hover:underline"
      >
        {result.advocates.length > 0 ? t("chat.seeMoreAdvocates") : t("chat.browseAdvocates")}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>

      <LawyerProfileDrawer
        lawyer={profile}
        open={Boolean(profile)}
        canBook={canBook}
        onClose={() => setProfile(null)}
        onBook={(lawyer) => {
          setProfile(null);
          setBooking(lawyer);
        }}
      />
      {canBook ? (
        <BookingDialog
          lawyer={booking}
          open={Boolean(booking)}
          source="ai_match"
          caseId={caseId}
          onClose={() => setBooking(null)}
          onBooked={() => setBooking(null)}
        />
      ) : null}
    </section>
  );
}

function ChangeMatchForm({
  initial,
  seed,
  onCancel,
  onResult,
}: {
  initial: AdvocateMatchResult;
  seed?: string | null;
  onCancel: () => void;
  onResult: (result: AdvocateMatchResult) => void;
}) {
  const { t, lang } = useTranslation();
  const [area, setArea] = useState(initial.case.practice_area ?? "");
  const [state, setState] = useState(initial.case.state ?? "");
  const [city, setCity] = useState(initial.case.city ?? "");
  const [language, setLanguage] = useState(initial.case.language ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    track(AnalyticsEvents.AI_MATCH_STARTED, { entry_point: "change", practice_area: area || "unknown" });
    try {
      const next = await matchAdvocates(
        {
          practice_area: area || null,
          state: state || null,
          city: city.trim() || null,
          language: language || null,
          forum: initial.case.forum,
          sub_issue: initial.case.sub_issue,
        },
        { seed },
      );
      onResult(next);
    } catch {
      setError(t("chat.matchFailed"));
    } finally {
      setBusy(false);
    }
  }

  const field = "h-10 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-[13px] text-foreground";
  return (
    <form
      onSubmit={apply}
      aria-label={t("chat.changeTitle")}
      className="space-y-3 rounded-2xl border border-black/[0.07] p-3.5 dark:border-white/[0.09]"
    >
      <p className="text-[13px] font-semibold">{t("chat.changeTitle")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-[12px] font-medium text-muted-foreground">
          {t("chat.caseType")}
          <select value={area} onChange={(e) => setArea(e.target.value)} className={field}>
            <option value="">—</option>
            {PRACTICE_AREAS.map((a) => (
              <option key={a} value={a}>
                {practiceAreaLabel(a, lang)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-medium text-muted-foreground">
          {t("chat.stateLabel")}
          <select value={state} onChange={(e) => setState(e.target.value)} className={field}>
            <option value="">—</option>
            {INDIAN_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-medium text-muted-foreground">
          {t("chat.cityLabel")}
          <input value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} className={field} />
        </label>
        <label className="space-y-1 text-[12px] font-medium text-muted-foreground">
          {t("chat.languageLabel")}
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>
            <option value="">{t("chat.anyLanguage")}</option>
            {LANGUAGE_OPTIONS.map((l) => (
              <option key={l} value={l}>
                {languageLabel(l, lang)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <p role="alert" className="text-[12px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className={cn("mp-btn-accent inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-[12.5px] font-semibold")}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {t("chat.showAdvocates")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="mp-btn-soft inline-flex h-9 items-center rounded-xl px-4 text-[12.5px] font-semibold"
        >
          {t("chat.cancelChange")}
        </button>
      </div>
    </form>
  );
}
