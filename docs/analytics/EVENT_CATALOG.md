# GA4 Event Catalog — BoloVakil

Events using `object_action` naming. All payloads pass through `sanitizeParams()` — forbidden keys (PII, legal content) are stripped.

**Two sinks.** `track()` dispatches each event to GA4 *and* to Microsoft Clarity under the
same name, so the two tools cross-reference one-to-one. The gates differ by design:

- **GA4** follows the opt-out model required by our Privacy Policy (DPDP): Consent Mode starts
  `granted`, and "Necessary only" switches it to `denied` (`readConsent()?.analytics !== false`).
- **Clarity** also runs unless declined, but sets cookies only after "Accept all".
- **Test mode:** open any page with `?ga_debug=1` to send events to GA4 **DebugView**
  (stored in this browser; `?ga_debug=0` turns it off).

**Property:** BoloVakil (account "BoloVakil", property 567842631). Configuration lives in
[GA4_ADMIN_SETUP.md](./GA4_ADMIN_SETUP.md) — key events, custom dimensions and stream settings.

The allowlisted subset of each payload is also promoted to Clarity **custom tags**
(`CLARITY_TAG_KEYS`): `page_type`, `user_role`, `account_type`, `cta_location`, `cta_type`,
`booking_step`, `booking_status`, `consultation_mode`, `matter_category`,
`practice_area_category`, `signup_method`, `authentication_method`, `error_type`,
`feature_name`, and the three `utm_*` keys. See [CLARITY_SETUP.md](./CLARITY_SETUP.md).

## Marketing

| Event | Params | Trigger |
|-------|--------|---------|
| `landing_page_viewed` | `page_type`, UTM | `/` page view (consent granted) |
| `marketing_cta_clicked` | `cta_location`, `cta_type`, `destination` | Hero, nav, Saarthi spotlight CTAs |
| `faq_opened` | `page_type` | `/faq` page view |
| `legal_page_viewed` | `page_type`, `page_path` | `/privacy`, `/terms` |

## Auth & onboarding

| Event | Params | Trigger |
|-------|--------|---------|
| `signup_started` | `signup_method`, `account_type` | Register form submit |
| `signup_completed` | `signup_method`, `account_type`, UTM | Successful registration |
| `login_started` | `authentication_method` | Login form submit |
| `login_completed` | `authentication_method`, `account_type`, UTM | Successful login |
| `logout_completed` | — | Explicit sign out |
| `password_reset_started` | — | Forgot password submit |
| `password_reset_completed` | — | Reset password success |
| `onboarding_started` | `signup_method` | Google role picker load |
| `onboarding_completed` | `account_type` | Google onboarding complete |
| `profile_page_viewed` | `profile_type` | Profile page load |
| `profile_saved` | `profile_type`, `profile_strength`, `fields_changed_count` | Citizen profile or advocate listing saved |

## Saarthi AI

| Event | Params | Trigger |
|-------|--------|---------|
| `ai_chat_started` | `session_type`, `entry_point` | First message in conversation |
| `ai_message_sent` | `has_attachment`, `message_count_bucket`, `interaction_type` | User sends message |
| `ai_response_received` | `latency_bucket`, `has_citations`, `response_status` | Stream completes |
| `ai_session_completed` | `message_count_bucket`, `session_type` | New chat, switch chat, leave Saarthi |
| `ai_response_copied` | `interaction_type` | Copy answer toolbar |
| `ask_page_viewed` | — | Saarthi page shown (guest ask page or signed-in Saarthi) |
| `question_submitted` | `source`, `length_bucket`, `lang`, `is_guest`, `example_topic` | A question is sent (typed, example chip or autosend) — **key event** |
| `question_blocked` | `reason`, `source`, `is_guest`, `error_code` | A question couldn't be sent (guest limit, empty wallet, rate limit, bot check, error) |
| `first_answer_shown` | `latency_bucket`, `ttft_bucket`, `has_citations`, `is_guest` | First answer of a session rendered |
| `saarthi_document_attached` | `file_type_category`, `file_size_bucket`, `processing_status` | File attached in Saarthi |
| `saarthi_voice_mode_activated` | `entry_point`, `is_guest`, `voice_supported` | Live voice opened |
| `voice_session_ended` | `duration_bucket`, `ended_by`, `is_guest` | Live voice session ends |
| `guest_signup_prompt_shown` | `trigger`, `is_guest` | Guest sees the sign-up wall |
| `guest_limit_reached` | `limit_type`, `reason`, `chats_used`, `voice_seconds_used` | Guest trial used up |

## Advocate matching (Saarthi)

Categories only — the case text never leaves the app.

| Event | Params | Trigger |
|-------|--------|---------|
| `ai_match_started` | `entry_point`, `practice_area` | Client changes the matched details |
| `ai_match_completed` | `entry_point`, `practice_area`, `result_count_bucket`, `best_location` | Advocates card shown for a new answer |
| `ai_match_lawyer_selected` | `entry_point`, `position`, `location_match`, `cta_type` | Profile or Book on a matched advocate |
| `booking_proposal_shown` | `entry_point`, `price_bucket` | Saarthi's booking card shown |
| `booking_proposal_confirmed` | `entry_point`, `booking_status`, `price_bucket` | Client taps Confirm & book (also sends `appointment_booked`) |
| `booking_proposal_changed` | `entry_point` | Client opens Change on the booking card |

## Documents

| Event | Params | Trigger |
|-------|--------|---------|
| `document_upload_started` | `file_type_category`, `file_size_bucket` | Upload begins |
| `document_upload_completed` | `processing_status` | Upload succeeds |
| `document_analysis_started` | `document_feature`, `entry_point` | Q&A submit on document detail |
| `document_analysis_completed` | `response_status`, `latency_bucket` | Q&A stream completes |
| `document_generated` | `document_feature` (document type) | Saarthi shows a newly drafted document |
| `document_downloaded` | `document_feature`, `file_type_category` | Drafted document downloaded |

## Research console (advocates, firms)

| Event | Params | Trigger |
|-------|--------|---------|
| `research_query_started` | `length_bucket`, `filter_applied` (jurisdiction set) | Research question submitted |
| `research_query_completed` | `response_status`, `latency_bucket`, `has_citations`, `result_count_bucket` | Answer finished or failed |

## Lawyer marketplace

| Event | Params | Trigger |
|-------|--------|---------|
| `lawyer_search_started` | `filter_type` | Search query changed |
| `lawyer_search_completed` | `result_count_bucket`, `filter_applied` | Results returned |
| `lawyer_filter_used` | `filter_type`, `filter_applied`, `sort_type` | Filter/sort changed |
| `lawyer_profile_viewed` | `booking_source` | Profile opened |
| `appointment_cta_clicked` | `booking_source` | Book button clicked |

## Appointments

| Event | Params | Trigger |
|-------|--------|---------|
| `appointment_started` | `booking_source`, `consultation_type` | Booking dialog opens |
| `appointment_slot_selected` | `appointment_mode` | When step completed |
| `appointment_details_completed` | `booking_source` | Matter step completed |
| `appointment_payment_started` | `payment_type`, `price_bucket`, `booking_source` | Confirm booking submit |
| `appointment_booked` | `booking_source`, `appointment_mode`, `booking_status` | Every booking, from the booking form or Saarthi's booking card — **key event** |
| `booking_abandoned` | `booking_step`, `booking_source` | Booking form closed before booking |
| `appointment_cancelled` | `booking_status` | Cancel from appointments list/detail |
| `consultation_joined` | `consultation_mode` | Room token fetched |
| `consultation_completed` | `completion_status` | Leave consultation room |
| `consultation_cancelled` | `consultation_mode` | Cancel in-room call |
| `consultation_action_performed` | `consultation_action` | Mute, camera, chat, etc. in the room |
| `consultation_duration_recorded` | `room_duration_bucket` | Leaving the room |

## Advocate listing

| Event | Params | Trigger |
|-------|--------|---------|
| `listing_setup_started` | `profile_type`, `setup_step` | Advocate opens the guided listing setup |
| `listing_setup_step_completed` | `profile_type`, `setup_step` | A setup step saved |
| `listing_published` | `profile_type`, `price_bucket`, `reason` | Listing goes live — **key event** |
| `listing_save_failed` | `profile_type`, `setup_step`, `error_type` | Saving the listing failed |
| `listing_activation_banner_shown` | `profile_type`, `prompt_kind` | Dashboard nudge to finish the listing |
| `listing_activation_banner_clicked` | `profile_type`, `prompt_kind`, `cta_type` | Nudge clicked |

## Wallet

| Event | Params | Trigger |
|-------|--------|---------|
| `wallet_balance_viewed` | — | Wallet page load |

## Engagement

| Event | Params | Trigger |
|-------|--------|---------|
| `feature_discovered` | `feature_name` | First visit to a major route per session |
| `dashboard_viewed` | — | Dashboard load |
| `error_page_viewed` | `error_type`, `page_path` | 404 page |

## Reserved (feature not live)

Defined in `events.ts` but not sent, because the feature doesn't exist yet — wire them up when it ships:

- `wallet_recharge_clicked`, `wallet_withdraw_clicked` — the wallet buttons are disabled ("soon")
- `payment_started`, `payment_completed` — no top-up payment flow yet
- `saarthi_matter_type_selected` — clients can't pick a matter type (only admins set it)

## Deferred (no routes yet)

Document in catalog only — do not instrument until features ship:

- `pricing_page_viewed`, `subscription_started`, `referral_shared`
- `blog_article_viewed`

## User properties

| Property | Values | Set when |
|----------|--------|----------|
| `user_type` | `guest`, `registered` | Page load, login/signup, logout |

Signed-in users also get a hashed `user_id` (never the raw id or email).
