"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, CheckCircle2, FileText, IndianRupee, Loader2, UserRound } from "lucide-react";

import { formatRupees } from "@/components/mera-vakil/advocate-match-model";
import { BookingDialog } from "@/components/lawyer-marketplace/booking-dialog";
import { AnalyticsEvents, bucketAmount, track } from "@/lib/analytics";
import { bookAppointment, getStoredUser } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import type { BookingProposal, LawyerProfile } from "@/lib/types";

type Booked = "confirmed" | "requested";

function whenLabel(proposal: BookingProposal, now: string, lang: string): string {
  if (proposal.time_slot.toLowerCase() === "immediate") return now;
  const day = new Date(`${proposal.date}T00:00:00`);
  const date = Number.isNaN(day.getTime())
    ? proposal.date
    : day.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { weekday: "short", day: "numeric", month: "short" });
  return `${date}, ${proposal.time_slot}`;
}

/**
 * A booking Saarthi prepared. Nothing is booked or charged until the client
 * taps Confirm; "Change" opens the normal booking dialog with these details.
 */
export function BookingProposalCard({
  proposal,
  caseId,
  fresh = false,
  entryPoint = "chat",
  onBooked,
}: {
  proposal: BookingProposal;
  caseId?: string | null;
  fresh?: boolean;
  entryPoint?: "chat" | "voice";
  /** Saves the booked state with the conversation. */
  onBooked?: (status: Booked) => void;
}) {
  const { t, lang } = useTranslation();
  const [state, setState] = useState<"idle" | "booking" | Booked>(proposal.booked ?? "idle");
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const tracked = useRef(false);

  function booked(status: Booked) {
    setState(status);
    onBooked?.(status);
  }

  useEffect(() => {
    if (!fresh || tracked.current) return;
    tracked.current = true;
    track(AnalyticsEvents.BOOKING_PROPOSAL_SHOWN, {
      entry_point: entryPoint,
      price_bucket: bucketAmount(proposal.amount_due ?? 0),
    });
  }, [fresh, entryPoint, proposal.amount_due]);

  const when = whenLabel(proposal, t("chat.slotNow"), lang);
  const fee = proposal.first_free ? t("chat.feeFreeFirst") : formatRupees(proposal.amount_due ?? proposal.fee);

  async function confirm() {
    setState("booking");
    setError(null);
    try {
      const created = await bookAppointment({
        lawyer_id: proposal.lawyer_id,
        date: proposal.date,
        time_slot: proposal.time_slot,
        matter_summary: proposal.matter_summary,
        source: "ai_match",
        citizen_name: proposal.citizen_name || getStoredUser()?.full_name || "Citizen",
        case_id: caseId ?? null,
      });
      const confirmed = created.status === "confirmed";
      booked(confirmed ? "confirmed" : "requested");
      track(AnalyticsEvents.BOOKING_PROPOSAL_CONFIRMED, {
        entry_point: entryPoint,
        booking_status: confirmed ? "confirmed" : "requested",
        price_bucket: bucketAmount(proposal.amount_due ?? 0),
      });
      // Every booking counts once as appointment_booked (the booking form sends its own).
      track(AnalyticsEvents.APPOINTMENT_BOOKED, {
        booking_source: "ai_match",
        appointment_mode: proposal.time_slot.toLowerCase() === "immediate" ? "immediate" : "scheduled",
        booking_status: confirmed ? "confirmed" : "requested",
      });
    } catch (err) {
      setState("idle");
      setError(t("chat.bookFailed").replace("{reason}", (err as Error).message || ""));
    }
  }

  if (state === "confirmed" || state === "requested") {
    return (
      <div
        role="status"
        className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-900/20 dark:text-emerald-200"
      >
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {state === "confirmed"
          ? t("chat.bookedConfirmed").replace("{name}", proposal.lawyer_name).replace("{when}", when)
          : t("chat.bookedRequested").replace("{name}", proposal.lawyer_name)}
      </div>
    );
  }

  const asProfile: LawyerProfile = {
    id: proposal.lawyer_id,
    full_name: proposal.lawyer_name,
    bar_council_id: "",
    practice_areas: [],
    city: "",
    jurisdictions: [],
    languages: [],
    years_experience: 0,
    rating: 0,
    review_count: 0,
    verified: true,
    hourly_rate_inr: proposal.fee,
    bio: "",
  };

  const row = "flex items-start gap-2.5 py-2";
  const label = "text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground";
  return (
    <section
      aria-labelledby={`proposal-${proposal.lawyer_id}`}
      className="rounded-2xl border border-primary/25 bg-white p-4 shadow-sm dark:border-primary/30 dark:bg-white/[0.03]"
    >
      <h3 id={`proposal-${proposal.lawyer_id}`} className="text-[14px] font-semibold tracking-tight">
        {t("chat.proposalTitle")}
      </h3>
      <dl className="mt-2 divide-y divide-black/[0.06] dark:divide-white/[0.08]">
        <div className={row}>
          <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <div>
            <dt className={label}>{t("chat.proposalAdvocate")}</dt>
            <dd className="text-[13.5px] font-medium">{proposal.lawyer_name}</dd>
          </div>
        </div>
        <div className={row}>
          <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <div>
            <dt className={label}>{t("chat.proposalWhen")}</dt>
            <dd className="text-[13.5px] font-medium">{when}</dd>
          </div>
        </div>
        <div className={row}>
          <IndianRupee className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <div>
            <dt className={label}>{t("chat.proposalFee")}</dt>
            <dd className="text-[13.5px] font-semibold">{fee}</dd>
          </div>
        </div>
        <div className={row}>
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <div>
            <dt className={label}>{t("chat.proposalMatter")}</dt>
            <dd className="text-[13px] leading-relaxed">{proposal.matter_summary}</dd>
          </div>
        </div>
      </dl>
      <p className="mt-2 text-[12px] text-muted-foreground">{t("chat.proposalNotYet")}</p>
      {error ? (
        <p role="alert" className="mt-2 text-[12px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={state === "booking"}
          className="mp-btn-accent inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold disabled:opacity-60"
        >
          {state === "booking" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {state === "booking" ? t("chat.bookingInProgress") : t("chat.confirmBook")}
        </button>
        <button
          type="button"
          onClick={() => {
            setChanging(true);
            track(AnalyticsEvents.BOOKING_PROPOSAL_CHANGED, { entry_point: entryPoint });
          }}
          disabled={state === "booking"}
          className="mp-btn-soft inline-flex h-10 items-center justify-center rounded-xl px-4 text-[13px] font-semibold"
        >
          {t("chat.changeBooking")}
        </button>
      </div>
      <BookingDialog
        lawyer={changing ? asProfile : null}
        open={changing}
        source="ai_match"
        caseId={caseId}
        prefill={{ date: proposal.date, slot: proposal.time_slot, matter: proposal.matter_summary }}
        onClose={() => setChanging(false)}
        onBooked={(created) => {
          setChanging(false);
          booked(created?.status === "confirmed" ? "confirmed" : "requested");
        }}
      />
    </section>
  );
}
