"use client";

import Script from "next/script";
import { useEffect } from "react";

import { clarityConsent, clarityRevoke } from "@/lib/analytics/clarity";
import { CLARITY_ENABLED, CLARITY_PROJECT_ID } from "@/lib/analytics/constants";
import { CONSENT_STORAGE_KEY, readConsent } from "@/lib/consent";

const TAG_SRC = `https://www.clarity.ms/tag/${CLARITY_PROJECT_ID}`;

/** Inserts the Clarity tag once (it isn't loaded for visitors who chose "Necessary only"). */
function loadClarityTag(): void {
  if (document.querySelector(`script[src="${TAG_SRC}"]`)) return;
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = TAG_SRC;
  document.head.appendChild(tag);
}

/** Removes Clarity cookies left from an earlier "Accept all", on this host and its parent domain. */
function eraseClarityCookies(): void {
  const host = window.location.hostname;
  const domains = ["", host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const name of ["_clck", "_clsk"]) {
    for (const domain of domains) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ""}`;
    }
  }
}

/**
 * Microsoft Clarity — session replay, heatmaps, rage/dead-click detection.
 *
 * Opt-out model for India (DPDP Act), matching GoogleAnalytics: the tag loads on every
 * visit. Before the user chooses, Clarity runs in no-consent mode — no cookies, a fresh
 * id per page view. "Accept all" grants analytics_Storage; "Necessary only" revokes and
 * erases the cookies — and on later visits the tag isn't loaded at all.
 *
 * Sensitive content is masked at the element level via CLARITY_MASK, so recordings
 * never carry chat, documents, case details or personal identifiers.
 */
export function MicrosoftClarity() {
  useEffect(() => {
    if (!CLARITY_ENABLED || !CLARITY_PROJECT_ID) return;
    const stored = readConsent();
    if (stored?.analytics === false) {
      // "Necessary only" from an earlier visit: no tag, and no cookies from before.
      eraseClarityCookies();
    } else {
      // Undecided (null) is treated as denied: recording continues, cookies do not.
      clarityConsent(stored?.analytics === true);
    }

    function onConsentChanged(event: Event) {
      const detail = (event as CustomEvent<{ analytics: boolean }>).detail;
      if (detail.analytics) {
        loadClarityTag();
        clarityConsent(true);
      } else {
        clarityConsent(false);
        clarityRevoke();
        eraseClarityCookies();
      }
    }

    window.addEventListener("legalos:consent-changed", onConsentChanged);
    return () => window.removeEventListener("legalos:consent-changed", onConsentChanged);
  }, []);

  if (!CLARITY_ENABLED || !CLARITY_PROJECT_ID) return null;

  return (
    <Script id="clarity-init" strategy="afterInteractive">
      {`
        (function(c,l,a,r,i,t,y){
            try {
              var stored = JSON.parse(localStorage.getItem("${CONSENT_STORAGE_KEY}") || "null");
              if (stored && stored.analytics === false) return; // chose "Necessary only"
            } catch (e) {}
            c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
            t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
            y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
        })(window, document, "clarity", "script", "${CLARITY_PROJECT_ID}");
      `}
    </Script>
  );
}
