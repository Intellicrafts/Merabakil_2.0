"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import {
  AnalyticsEvents,
  captureUtmFromSearch,
  resolvePageType,
  track,
  trackFeatureDiscovery,
  trackPageView,
  utmAsAnalyticsParams,
} from "@/lib/analytics";
import { clarityIdentify, claritySetTag } from "@/lib/analytics/clarity";
import { hashUserId } from "@/lib/analytics/user-id";
import { getStoredUser, primaryRole } from "@/lib/api";
import { readConsent } from "@/lib/consent";

/** URL params that only reflect UI state (open conversation, debug switch) —
 *  changing them is not a new page view. */
const STATE_PARAMS = new Set(["c", "ga_debug"]);

function pageKey(pathname: string, params: URLSearchParams): string {
  const meaningful = new URLSearchParams();
  params.forEach((value, key) => {
    if (!STATE_PARAMS.has(key)) meaningful.append(key, value);
  });
  const search = meaningful.toString();
  return search ? `${pathname}?${search}` : pathname;
}

export function PageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    // Opt-out model: track unless the user explicitly chose "Necessary only".
    if (readConsent()?.analytics === false) return;

    const search = searchParams.toString();
    captureUtmFromSearch(search ? `?${search}` : "");

    const key = pageKey(pathname, new URLSearchParams(search));
    if (lastPath.current === key) return;
    lastPath.current = key;

    const pageType = resolvePageType(pathname);
    const utm = utmAsAnalyticsParams();

    // Clarity stitches a user's journey across devices only when identify() is called
    // per page; custom-page-id is the route so recordings are filterable by section.
    claritySetTag("page_type", pageType);
    const user = getStoredUser();
    if (user) {
      const role = primaryRole(user.roles);
      claritySetTag("user_role", role);
      void hashUserId(user.user_id).then((hashed) => {
        if (hashed) clarityIdentify(hashed, undefined, pathname, role);
      });
    }

    trackPageView({
      page_path: pathname,
      page_title: document.title,
      page_type: pageType,
      ...utm,
    });

    trackFeatureDiscovery(pageType);

    if (pathname === "/") {
      track(AnalyticsEvents.LANDING_PAGE_VIEWED, { page_type: "marketing_landing", ...utm });
    }
    if (pathname === "/privacy" || pathname === "/terms") {
      track(AnalyticsEvents.LEGAL_PAGE_VIEWED, { page_type: "legal", page_path: pathname });
    }
    if (pathname === "/faq") {
      track(AnalyticsEvents.FAQ_OPENED, { page_type: "faq" });
    }
  }, [pathname, searchParams]);


  return null;
}
