import type {
  AdminChatStats,
  AdminChatUserSummary,
  AdminConversationDetail,
  AdminConversationPatch,
  AdminConversationSummary,
  AuthResponse,
  CaseBriefExtraction,
  CaseShare,
  CaseStatus,
  Category,
  ConversationTurn,
  DraftPayload,
  GoogleAuthResult,
  IngestionJob,
  IngestionResult,
  KnowledgeDocument,
  KnowledgeGraph,
  LegalCase,
  Page,
  ResearchResponse,
  UploadDocumentResponse,
  UserDocument,
  AuthUser,
  CitizenProfile,
  CitizenProfileInput,
  WalletBalance,
  WalletListResponse,
  WalletTransaction,
  WalletTransactionList,
  LawyerMatchResult,
  VerifyResult,
  AdvocateMatchResult,
  BookingQuote,
  MatchedCase,
} from "@/lib/types";
import type {
  ActivityLogPage,
  AppointmentMessage,
  AppointmentRecord,
  JoinStateDto,
  RankedMarketplaceLawyer,
  RoomTokenResponse,
  SessionHealth,
} from "@/lib/appointment-types";

import {
  AnalyticsEvents,
  bucketCount,
  clearAnalyticsUser,
  setAnalyticsUser,
  setUserType,
  track,
} from "@/lib/analytics";
import { clearAvatarUrl, storeAvatarUrl } from "@/lib/avatar";
import {
  authServiceUrl,
  billingServiceUrl,
  caseServiceUrl,
  documentServiceUrl,
  ingestionServiceUrl,
  marketplaceServiceUrl,
  researchServiceUrl,
} from "@/lib/service-urls";

const TOKEN_KEY = "legalos.access_token";
const REFRESH_TOKEN_KEY = "legalos.refresh_token";
const USER_KEY = "legalos.user";

let refreshPromise: Promise<string> | null = null;

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

/** Returns a valid (non-expired) access token, refreshing automatically if needed. */
export async function ensureFreshToken(): Promise<string | null> {
  const token = getToken();
  if (!token) return null;
  try {
    const exp = JSON.parse(atob(token.split(".")[1]))?.exp as number | undefined;
    if (exp && exp * 1000 > Date.now() + 30_000) return token; // still fresh
  } catch {}
  return refreshAccessToken().catch(() => null);
}

function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(REFRESH_TOKEN_KEY);
}

function setTokens(accessToken: string, refreshToken: string): void {
  window.localStorage.setItem(TOKEN_KEY, accessToken);
  window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

/**
 * Most-privileged role, for analytics segmentation. Never a name or email — this value
 * is displayed in plaintext on the Clarity dashboard as the session's friendly name.
 */
export function primaryRole(roles: string[] | undefined): string {
  if (!roles?.length) return "unknown";
  for (const role of ["admin", "law_firm", "enterprise", "advocate", "citizen"]) {
    if (roles.includes(role)) return role;
  }
  return "other";
}

/** Fired whenever the session is established or cleared, so client components
 *  (e.g. the Saarthi dual-mode layout) can react without a full reload. */
export const AUTH_CHANGED_EVENT = "legalos:auth-changed";

function notifyAuthChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function setSession(auth: AuthResponse): void {
  setTokens(auth.tokens.access_token, auth.tokens.refresh_token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
  if (auth.user.avatar_url) {
    storeAvatarUrl(auth.user.avatar_url);
  }
  void setAnalyticsUser(auth.user.user_id, primaryRole(auth.user.roles));
  setUserType("registered");
  notifyAuthChanged();
}

export function clearSession(): void {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  clearAvatarUrl();
  clearAnalyticsUser();
  setUserType("guest");
  notifyAuthChanged();
}

/** User-initiated sign out — tracks logout then clears session. */
export function signOut(): void {
  track(AnalyticsEvents.LOGOUT_COMPLETED);
  clearSession();
}

function redirectToLogin(reason = "session-expired"): void {
  if (typeof window === "undefined") return;
  clearSession();
  const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
  window.location.assign(`/login?reason=${reason}&next=${next}`);
}

async function refreshAccessToken(): Promise<string> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    redirectToLogin("session-expired");
    throw new Error("Session expired. Please sign in again.");
  }

  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await fetch(`${authServiceUrl()}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        redirectToLogin("session-expired");
        throw new Error("Session expired. Please sign in again.");
      }
      const tokens = (await res.json()) as { access_token: string; refresh_token: string };
      setTokens(tokens.access_token, tokens.refresh_token);
      return tokens.access_token;
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export async function authorizedFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const token = getToken();
  if (!token) throw new Error("Not authenticated");

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(url, { ...init, headers });
  if (res.status !== 401 || !retry) return res;

  await refreshAccessToken();
  const nextToken = getToken();
  if (!nextToken) throw new Error("Not authenticated");

  const retryHeaders = new Headers(init.headers);
  retryHeaders.set("Authorization", `Bearer ${nextToken}`);
  return fetch(url, { ...init, headers: retryHeaders });
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function updateStoredUser(patch: Partial<AuthUser>): AuthUser | null {
  const stored = getStoredUser();
  if (!stored) return null;
  const updated = { ...stored, ...patch };
  window.localStorage.setItem(USER_KEY, JSON.stringify(updated));
  return updated;
}

/** Refresh JWT from DB and merge latest user fields into cached session. */
export async function syncStoredUser(): Promise<AuthUser | null> {
  const stored = getStoredUser();
  if (!stored) return null;
  try {
    await refreshAccessToken();
    const me = await apiFetch<AuthUser>(`${authServiceUrl()}/api/v1/users/me`, {
      headers: authHeaders(),
    });
    const updated = updateStoredUser({
      roles: me.roles,
      permissions: me.permissions,
      full_name: me.full_name,
      avatar_url: me.avatar_url ?? null,
    });
    if (me.avatar_url) storeAvatarUrl(me.avatar_url);
    return updated;
  } catch {
    return stored;
  }
}

export async function getCitizenProfile(): Promise<CitizenProfile> {
  return apiFetch<CitizenProfile>(`${authServiceUrl()}/api/v1/users/me/profile`, {
    headers: authHeaders(),
  });
}

export async function updateCitizenProfile(payload: CitizenProfileInput): Promise<CitizenProfile> {
  return apiFetch<CitizenProfile>(`${authServiceUrl()}/api/v1/users/me/profile`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
}

export async function uploadProfileAvatar(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", blob, blob.type.includes("webp") ? "avatar.webp" : "avatar.jpg");
  const res = await authorizedFetch(`${authServiceUrl()}/api/v1/users/me/avatar`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) return parseError(res);
  const body = (await res.json()) as { avatar_url: string };
  updateStoredUser({ avatar_url: body.avatar_url });
  return body.avatar_url;
}

export async function uploadLawyerAvatar(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const res = await authorizedFetch(`${marketplaceServiceUrl()}/api/v1/lawyers/me/avatar`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) return parseError(res);
  const body = (await res.json()) as { photo_url: string };
  return body.photo_url;
}

export async function deleteProfileAvatar(): Promise<void> {
  await apiFetch<void>(`${authServiceUrl()}/api/v1/users/me/avatar`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  updateStoredUser({ avatar_url: null });
  clearAvatarUrl();
}

const AUTH_OFFLINE_MESSAGE =
  "Auth service is offline. From the project root run: make native";

function isProxyOrOfflineStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

async function parseError(res: Response): Promise<never> {
  let message = `Request failed (${res.status})`;
  try {
    const body = await res.json();
    if (typeof body.message === "string") {
      message = body.message;
    } else if (typeof body.detail === "string") {
      message = body.detail;
    } else if (Array.isArray(body.detail)) {
      message = body.detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join("; ") || message;
    } else if (body.detail && typeof body.detail === "object") {
      const detail = body.detail as { message?: string; join_state?: string };
      if (typeof detail.message === "string") message = detail.message;
      else if (typeof detail.join_state === "string") message = `Join window is ${detail.join_state}`;
    }
  } catch {
    /* ignore */
  }
  if (isProxyOrOfflineStatus(res.status) || (res.status === 500 && message.startsWith("Request failed"))) {
    throw new Error(AUTH_OFFLINE_MESSAGE);
  }
  if (res.status === 401 && message.startsWith("Request failed")) {
    message = "Invalid email or password.";
  } else if (res.status === 409) {
    message =
      message.includes("already exists")
        ? "An account with this email already exists. Please sign in instead."
        : message;
  }
  throw new Error(message);
}

async function postAuthJson<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${authServiceUrl()}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(AUTH_OFFLINE_MESSAGE);
  }
  if (!res.ok) return parseError(res);
  return res.json();
}

function authHeaders(json = true): HeadersInit {
  const token = getToken();
  if (!token) throw new Error("Not authenticated");
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authorizedFetch(url, init ?? {});
  if (!res.ok) return parseError(res);
  if (res.status === 204) return undefined as T;
  return res.json();
}

export async function probeAuthService(): Promise<boolean> {
  try {
    const res = await fetch(`${authServiceUrl()}/health`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  return postAuthJson<AuthResponse>("/api/v1/auth/login", { email, password });
}

export type AcquisitionInput = {
  gclid?: string;
  utm_source?: string;
  utm_campaign?: string;
};

export async function register(
  email: string,
  full_name: string,
  password: string,
  role: string,
  verificationToken: string,
  consent?: { terms_version: string; privacy_version: string },
  acquisition?: AcquisitionInput,
): Promise<AuthResponse> {
  return postAuthJson<AuthResponse>("/api/v1/auth/register", {
    email,
    full_name,
    password,
    role,
    verification_token: verificationToken,
    terms_version: consent?.terms_version,
    privacy_version: consent?.privacy_version,
    acquisition,
  });
}

export type OtpPurpose = "register" | "login";

export type OtpSendResponse = {
  message: string;
};

export async function sendOtp(email: string, purpose: OtpPurpose): Promise<OtpSendResponse> {
  return postAuthJson<OtpSendResponse>("/api/v1/auth/otp/send", { email, purpose });
}

export async function verifyRegisterOtp(
  email: string,
  code: string,
): Promise<{ verification_token: string }> {
  return postAuthJson<{ verification_token: string }>("/api/v1/auth/otp/verify", {
    email,
    purpose: "register",
    code,
  });
}

export async function verifyLoginOtp(email: string, code: string): Promise<AuthResponse> {
  return postAuthJson<AuthResponse>("/api/v1/auth/otp/verify", {
    email,
    purpose: "login",
    code,
  });
}

export async function loginWithGoogle(idToken: string): Promise<GoogleAuthResult> {
  return postAuthJson<GoogleAuthResult>("/api/v1/auth/google", { id_token: idToken });
}

export async function completeGoogleRegistration(
  onboardingToken: string,
  role: string,
  consent?: { terms_version: string; privacy_version: string },
  acquisition?: AcquisitionInput,
): Promise<AuthResponse> {
  return postAuthJson<AuthResponse>("/api/v1/auth/google/complete", {
    onboarding_token: onboardingToken,
    role,
    terms_version: consent?.terms_version,
    privacy_version: consent?.privacy_version,
    acquisition,
  });
}

export async function requestPasswordReset(email: string): Promise<void> {
  const res = await fetch(`${authServiceUrl()}/api/v1/auth/password-reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) return parseError(res);
}

export async function confirmPasswordReset(
  token: string,
  newPassword: string,
): Promise<void> {
  const res = await fetch(`${authServiceUrl()}/api/v1/auth/password-reset/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, new_password: newPassword }),
  });
  if (!res.ok) return parseError(res);
}

export async function listUsers(
  page = 1,
  size = 20,
  opts?: { search?: string; is_active?: boolean; role?: string },
): Promise<Page<AuthUser>> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (opts?.search) params.set("search", opts.search);
  if (opts?.is_active !== undefined) params.set("is_active", String(opts.is_active));
  if (opts?.role) params.set("role", opts.role);
  return apiFetch(`${authServiceUrl()}/api/v1/users?${params}`, {
    headers: authHeaders(),
  });
}

export async function adminUpdateUser(
  userId: string,
  body: { full_name?: string; is_active?: boolean },
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`${authServiceUrl()}/api/v1/users/${userId}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

export async function adminGetUserWallet(userId: string): Promise<WalletBalance> {
  return apiFetch<WalletBalance>(`${billingServiceUrl()}/api/v1/wallet/${userId}`, {
    headers: authHeaders(),
  });
}

/**
 * Verify the advocate's enrolment. The server checks it with the Bar Council of
 * the saved office state (from the pincode); `manualReview` hands it to our team.
 */
export async function verifyMyEnrollment(
  enrollmentNumber: string,
  options?: { manualReview?: boolean },
): Promise<VerifyResult> {
  const res = await authorizedFetch(`${marketplaceServiceUrl()}/api/v1/lawyers/me/verify`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ enrollment_number: enrollmentNumber, manual_review: Boolean(options?.manualReview) }),
  });
  if (res.status === 422) throw await listingValidationError(res);
  if (!res.ok) return parseError(res);
  return (await res.json()) as VerifyResult;
}

export async function adminGetLawyerByUser(userId: string): Promise<LawyerMatchResult> {
  return apiFetch<LawyerMatchResult>(
    `${marketplaceServiceUrl()}/api/v1/admin/lawyers/by-user/${userId}`,
    { headers: authHeaders() },
  );
}

export async function adminVerifyLawyer(lawyerId: string, state?: string): Promise<VerifyResult> {
  return apiFetch<VerifyResult>(
    `${marketplaceServiceUrl()}/api/v1/admin/lawyers/${lawyerId}/verify`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ state: state ?? null }),
    },
  );
}

/** An admin's decision on an enrolment the automatic check couldn't confirm. */
export async function adminReviewLawyerVerification(
  lawyerId: string,
  decision: "approve" | "reject",
  note?: string,
): Promise<VerifyResult> {
  return apiFetch<VerifyResult>(`${marketplaceServiceUrl()}/api/v1/admin/lawyers/${lawyerId}/review`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ decision, note: note?.trim() || null }),
  });
}

export async function listCategories(): Promise<Category[]> {
  return apiFetch(`${ingestionServiceUrl()}/api/v1/knowledge/categories`, {
    headers: authHeaders(),
  });
}

export async function listKnowledgeDocuments(
  page = 1,
  size = 20,
  docType?: string,
): Promise<Page<KnowledgeDocument>> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (docType) params.set("doc_type", docType);
  return apiFetch(`${ingestionServiceUrl()}/api/v1/knowledge/documents?${params}`, {
    headers: authHeaders(),
  });
}

export async function listIngestionJobs(page = 1, size = 20): Promise<Page<IngestionJob>> {
  return apiFetch(`${ingestionServiceUrl()}/api/v1/knowledge/jobs?page=${page}&size=${size}`, {
    headers: authHeaders(),
  });
}

export async function getJob(jobId: string): Promise<IngestionJob> {
  return apiFetch(`${ingestionServiceUrl()}/api/v1/knowledge/jobs/${jobId}`, {
    headers: authHeaders(),
  });
}

export async function getKnowledgeGraph(limit = 200): Promise<KnowledgeGraph> {
  return apiFetch(`${ingestionServiceUrl()}/api/v1/knowledge/graph?limit=${limit}`, {
    headers: authHeaders(),
  });
}

export async function uploadDocument(
  file: File,
  meta: { title: string; doc_type: string; jurisdiction?: string; async_mode?: boolean },
): Promise<UploadDocumentResponse> {
  const form = new FormData();
  form.append("file", file);
  form.append("title", meta.title);
  form.append("doc_type", meta.doc_type);
  if (meta.jurisdiction) form.append("jurisdiction", meta.jurisdiction);
  form.append("async_mode", String(meta.async_mode ?? false));

  const res = await authorizedFetch(`${ingestionServiceUrl()}/api/v1/knowledge/documents/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) return parseError(res);
  const data = await res.json();
  if (res.status === 202) return { kind: "job", data: data as IngestionJob };
  return { kind: "result", data: data as IngestionResult };
}

export async function reindexKnowledgeDocument(
  documentId: string,
  force = true,
): Promise<IngestionResult> {
  const params = new URLSearchParams({ force: String(force) });
  return apiFetch(
    `${ingestionServiceUrl()}/api/v1/knowledge/documents/${documentId}/reindex?${params}`,
    {
      method: "POST",
      headers: authHeaders(),
    },
  );
}

export async function reindexKnowledgeSource(
  sourceUri: string,
  force = true,
): Promise<IngestionResult> {
  return apiFetch(`${ingestionServiceUrl()}/api/v1/knowledge/sources/reindex`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ source_uri: sourceUri, force }),
  });
}

export async function listUserDocuments(
  page = 1,
  size = 20,
  caseId?: string | null,
): Promise<Page<UserDocument>> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (caseId) params.set("case_id", caseId);
  return apiFetch(`${documentServiceUrl()}/api/v1/documents?${params}`, {
    headers: authHeaders(),
  });
}

export async function listCaseDocuments(caseId: string): Promise<UserDocument[]> {
  return apiFetch<UserDocument[]>(`${documentServiceUrl()}/api/v1/documents/case/${encodeURIComponent(caseId)}`, {
    headers: authHeaders(),
  });
}

export async function uploadCaseDocument(
  caseId: string,
  file: File,
  meta: { title: string; doc_type: string },
): Promise<UserDocument> {
  const form = new FormData();
  form.append("file", file);
  form.append("title", meta.title);
  form.append("doc_type", meta.doc_type);
  form.append("case_id", caseId);

  const res = await authorizedFetch(`${documentServiceUrl()}/api/v1/documents/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) return parseError(res);
  return res.json();
}

export async function getUserDocument(documentId: string): Promise<UserDocument> {
  return apiFetch(`${documentServiceUrl()}/api/v1/documents/${documentId}`, {
    headers: authHeaders(),
  });
}

export async function uploadUserDocument(
  file: File,
  meta: { title: string; doc_type?: string },
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UserDocument> {
  if (onProgress) {
    return uploadUserDocumentWithProgress(file, meta, onProgress, signal);
  }
  const form = new FormData();
  form.append("file", file);
  form.append("title", meta.title);
  form.append("doc_type", meta.doc_type ?? "user_upload");

  const res = await authorizedFetch(`${documentServiceUrl()}/api/v1/documents/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) return parseError(res);
  return res.json();
}

export async function uploadUserDocumentWithProgress(
  file: File,
  meta: { title: string; doc_type?: string },
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UserDocument> {
  const token = getToken();
  if (!token) throw new Error("Not authenticated");
  const form = new FormData();
  form.append("file", file);
  form.append("title", meta.title);
  form.append("doc_type", meta.doc_type ?? "user_upload");

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${documentServiceUrl()}/api/v1/documents/upload`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      cleanup();
      xhr.abort();
      reject(new DOMException("Upload aborted", "AbortError"));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      onProgress(Math.min(95, Math.round((event.loaded / event.total) * 90)));
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        try {
          resolve(JSON.parse(xhr.responseText) as UserDocument);
        } catch {
          reject(new Error("Upload succeeded but the response was invalid."));
        }
        return;
      }
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; detail?: string };
        reject(new Error(body.message || body.detail || `Upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error("Could not reach the document service."));
    };
    xhr.send(form);
  });
}

export async function getDocumentText(
  documentId: string,
): Promise<{ text: string; title: string; status: string; filename?: string | null }> {
  return apiFetch(`${documentServiceUrl()}/api/v1/documents/${documentId}/text`, {
    headers: authHeaders(),
  });
}

export async function fetchDocumentFile(documentId: string): Promise<Blob> {
  const res = await authorizedFetch(`${documentServiceUrl()}/api/v1/documents/${documentId}/file`, {
    headers: authHeaders(false),
  });
  if (!res.ok) return parseError(res);
  return res.blob();
}

export async function runResearch(
  query: string,
  jurisdiction?: string,
  history: ConversationTurn[] = [],
): Promise<ResearchResponse> {
  return apiFetch(`${researchServiceUrl()}/api/v1/research`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ query, jurisdiction: jurisdiction || null, history }),
  });
}

export interface ResearchStreamHandlers {
  /** The server accepted the question (passed input + wallet checks); fires once. */
  onAccepted?: () => void;
  onStatus?: (stage: string, message: string) => void;
  onToken?: (text: string) => void;
  /** Fired as soon as citations are ready — before suggestions arrive. */
  onCitations?: (result: ResearchResponse) => void;
  /** Fired immediately after `done` when a draft is being generated — show loading card. */
  onDraftStatus?: () => void;
  /** Fired when the draft document is ready — render the card. Arrives before `done`. */
  onDraft?: (draft: DraftPayload) => void;
  /** Guest stream only: messages this device has left today, from the server's counter. */
  onGuestRemaining?: (remaining: number) => void;
  /** Follow-up questions — sent after `done`, so they arrive once the answer is complete. */
  onSuggestions?: (suggestions: string[]) => void;
}

function parseSseBlock(block: string): { event: string; data: string } | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    // ":" comment lines are server keepalives — ignored here, they only reset the stall timer.
  }
  return data.length ? { event, data: data.join("\n") } : null;
}

/** Why a Saarthi answer failed. The UI maps `code` to friendly, translated copy. */
export type ChatErrorCode =
  | "network"
  | "offline"
  | "timeout"
  | "rate_limited"
  | "insufficient_balance"
  | "ai_unavailable"
  | "interrupted"
  | "rejected"
  | "auth"
  | "server_error";

export class ChatStreamError extends Error {
  constructor(
    public readonly code: ChatErrorCode,
    /** Server-provided user-facing copy, when there is one. */
    public readonly serverMessage?: string,
  ) {
    super(code);
    this.name = "ChatStreamError";
  }
}

const STREAM_STALL_MS = 45_000;

/** Abort signal that fires on the caller's abort OR when the stream goes silent. */
function stallGuard(userSignal?: AbortSignal) {
  const ctrl = new AbortController();
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touch = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ctrl.abort();
    }, STREAM_STALL_MS);
  };
  const onUserAbort = () => ctrl.abort();
  if (userSignal) {
    if (userSignal.aborted) ctrl.abort();
    else userSignal.addEventListener("abort", onUserAbort, { once: true });
  }
  touch();
  return {
    signal: ctrl.signal,
    touch,
    isStalled: () => stalled,
    dispose: () => {
      if (timer) clearTimeout(timer);
      userSignal?.removeEventListener("abort", onUserAbort);
    },
  };
}

function statusToChatError(status: number): ChatStreamError {
  if (status === 429) return new ChatStreamError("rate_limited");
  if (status === 402) return new ChatStreamError("insufficient_balance");
  if (status === 401 || status === 403) return new ChatStreamError("auth");
  if (status === 422 || status === 400) return new ChatStreamError("rejected");
  return new ChatStreamError("server_error");
}

function toChatError(err: unknown, guard: ReturnType<typeof stallGuard>): unknown {
  if (err instanceof ChatStreamError) return err;
  if (guard.isStalled()) return new ChatStreamError("timeout");
  if (err instanceof DOMException && err.name === "AbortError") return err; // user pressed Stop
  if (typeof navigator !== "undefined" && navigator.onLine === false) return new ChatStreamError("offline");
  return new ChatStreamError("network");
}

export async function attachDocumentToSession(
  sessionId: string,
  documentId: string,
): Promise<void> {
  const res = await authorizedFetch(
    `${researchServiceUrl()}/api/v1/research/sessions/${sessionId}/documents`,
    {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ document_id: documentId }),
    },
  );
  if (!res.ok) return parseError(res);
}

export async function detachDocumentFromSession(
  sessionId: string,
  documentId: string,
): Promise<void> {
  await authorizedFetch(
    `${researchServiceUrl()}/api/v1/research/sessions/${sessionId}/documents/${documentId}`,
    { method: "DELETE", headers: authHeaders() },
  );
}

/** Rewind Saarthi's server memory to the first `keepTurns` turns (edit & resend). */
export async function truncateSession(sessionId: string, keepTurns: number): Promise<void> {
  await authorizedFetch(`${researchServiceUrl()}/api/v1/research/sessions/${sessionId}/truncate`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ keep_turns: Math.max(0, keepTurns) }),
  });
}

/** Forget a deleted conversation server-side: history, attachments, learned facts. */
export async function forgetSession(sessionId: string): Promise<void> {
  await authorizedFetch(`${researchServiceUrl()}/api/v1/research/sessions/${sessionId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
}

export async function streamResearch(
  query: string,
  jurisdiction: string | undefined,
  history: ConversationTurn[],
  handlers: ResearchStreamHandlers,
  options?: { documentId?: string; documentIds?: string[]; signal?: AbortSignal; sessionId?: string },
): Promise<ResearchResponse> {
  // documentId triggers exclusive document-scoped search (e.g. document detail page).
  // Saarthi chat uses server-side session documents instead — do not pass documentId there.
  const path = options?.documentId
    ? `/api/v1/research/document/${options.documentId}/stream`
    : "/api/v1/research/stream";

  const guard = stallGuard(options?.signal);
  try {
    let res: Response;
    try {
      res = await authorizedFetch(`${researchServiceUrl()}${path}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          query,
          jurisdiction: jurisdiction || null,
          history,
          session_id: options?.sessionId ?? null,
          document_ids: options?.documentIds?.length ? options.documentIds : undefined,
        }),
        signal: guard.signal,
      });
    } catch (err) {
      throw toChatError(err, guard);
    }
    if (!res.ok) throw statusToChatError(res.status);
    return await consumeResearchStream(res, handlers, guard);
  } finally {
    guard.dispose();
  }
}

/** Thrown when the guest daily limit (server-side, per device) is hit → show the signup wall. */
export class GuestLimitError extends Error {
  constructor() {
    super("guest_limit");
    this.name = "GuestLimitError";
  }
}

/** Busy network (many guests on one IP): the server wants a Turnstile bot check first. */
export class GuestChallengeError extends Error {
  constructor() {
    super("challenge_required");
    this.name = "GuestChallengeError";
  }
}

async function isChallenge(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  try {
    const body = (await res.json()) as { detail?: { code?: string } };
    return body.detail?.code === "challenge_required";
  } catch {
    return false;
  }
}

/**
 * Anonymous (logged-out) research stream — no auth header, hits /stream/guest.
 * Server enforces the per-device daily cap (429 → GuestLimitError), may ask for a
 * bot check on busy networks (403 → GuestChallengeError) and reports what's left
 * in `X-Guest-Remaining` (→ handlers.onGuestRemaining).
 */
export async function streamResearchGuest(
  query: string,
  jurisdiction: string | undefined,
  history: ConversationTurn[],
  handlers: ResearchStreamHandlers,
  options?: { signal?: AbortSignal; sessionId?: string; deviceId?: string; turnstileToken?: string },
): Promise<ResearchResponse> {
  const guard = stallGuard(options?.signal);
  try {
    let res: Response;
    try {
      res = await fetch(`${researchServiceUrl()}/api/v1/research/stream/guest`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(options?.deviceId ? { "X-Guest-Id": options.deviceId } : {}),
          ...(options?.turnstileToken ? { "X-Turnstile-Token": options.turnstileToken } : {}),
        },
        body: JSON.stringify({
          query,
          jurisdiction: jurisdiction || null,
          history,
          session_id: options?.sessionId ?? null,
        }),
        signal: guard.signal,
      });
    } catch (err) {
      throw toChatError(err, guard);
    }
    if (res.status === 429) throw new GuestLimitError();
    if (await isChallenge(res)) throw new GuestChallengeError();
    if (!res.ok) throw statusToChatError(res.status);
    const remaining = Number(res.headers.get("X-Guest-Remaining"));
    if (Number.isFinite(remaining) && res.headers.has("X-Guest-Remaining")) {
      handlers.onGuestRemaining?.(remaining);
    }
    return await consumeResearchStream(res, handlers, guard);
  } finally {
    guard.dispose();
  }
}

/**
 * Mint a single-use guest voice token (server IP-caps to 1/day → 429 →
 * GuestLimitError). Other failures throw a plain Error so the UI can show
 * "voice unavailable" rather than the limit wall.
 */
export async function fetchGuestVoiceToken(): Promise<string> {
  const res = await fetch(`${researchServiceUrl()}/api/v1/research/voice/guest-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  if (res.status === 429) throw new GuestLimitError();
  if (!res.ok) throw new Error("guest_voice_unavailable");
  const data = (await res.json()) as { token: string };
  return data.token;
}

const DEFAULT_DISCLAIMER =
  "This response is generated by an AI system for informational purposes only and does not constitute legal advice.";

function normaliseResult(payload: ResearchResponse, suggestions?: string[]): ResearchResponse {
  return {
    ...payload,
    web_sources: payload.web_sources ?? [],
    web_images: payload.web_images ?? [],
    suggestions: suggestions ?? payload.suggestions ?? [],
    disclaimer: payload.disclaimer ?? DEFAULT_DISCLAIMER,
  };
}

/** After `done` the answer is complete; keep listening (bounded) for the
 *  follow-up suggestions the server sends next, then release the connection. */
function readSuggestionsAfterDone(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  pending: string,
  handlers: ResearchStreamHandlers,
): void {
  if (!handlers.onSuggestions) {
    reader.cancel().catch(() => {});
    return;
  }
  const deadline = Date.now() + 30_000;
  void (async () => {
    let buffer = pending;
    try {
      // Let the caller finish handling the resolved answer before suggestions land on it.
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (;;) {
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          const parsed = parseSseBlock(block);
          if (parsed?.event !== "suggestions") continue;
          try {
            const p = JSON.parse(parsed.data) as { suggestions?: string[] };
            handlers.onSuggestions?.(p.suggestions ?? []);
          } catch {
            /* suggestions are optional */
          }
          return;
        }
        if (Date.now() > deadline) return;
        const chunk = await reader.read();
        if (chunk.done) return;
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    } catch {
      /* stopped or dropped — the answer is already shown */
    } finally {
      reader.cancel().catch(() => {});
    }
  })();
}

/**
 * Shared SSE consumer for the member + guest research streams. Resolves with the
 * `done` result; rejects with ChatStreamError on an `error` event, a dropped
 * connection or a stalled stream (AbortError if the caller stopped it).
 */
async function consumeResearchStream(
  res: Response,
  handlers: ResearchStreamHandlers,
  guard: ReturnType<typeof stallGuard>,
): Promise<ResearchResponse> {
  if (!res.body) throw new ChatStreamError("server_error");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: ResearchResponse | null = null;
  let finished = false;
  let accepted = false;
  // Older backends don't send `accepted`; the first answer content implies it.
  const accept = () => {
    if (accepted) return;
    accepted = true;
    handlers.onAccepted?.();
  };

  const handle = (block: string) => {
    const parsed = parseSseBlock(block);
    if (!parsed) return;
    let payload: unknown;
    try {
      payload = JSON.parse(parsed.data);
    } catch {
      return; // one malformed event must not kill the whole answer
    }
    switch (parsed.event) {
      case "accepted":
        accept();
        break;
      case "status": {
        const p = payload as { stage: string; message: string };
        handlers.onStatus?.(p.stage, p.message);
        break;
      }
      case "token":
        accept();
        handlers.onToken?.((payload as { text: string }).text);
        break;
      case "error": {
        const p = payload as { code?: ChatErrorCode; message?: string };
        throw new ChatStreamError(p.code ?? "server_error", p.message || undefined);
      }
      case "citations":
        accept();
        handlers.onCitations?.(normaliseResult(payload as ResearchResponse, []));
        break;
      case "draft_status":
        handlers.onDraftStatus?.();
        break;
      case "draft":
        handlers.onDraft?.(payload as DraftPayload);
        break;
      case "done":
        accept();
        result = normaliseResult(payload as ResearchResponse);
        finished = true;
        break;
    }
  };

  let afterDone = "";
  let streamEnded = false;
  try {
    while (!finished) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (err) {
        throw toChatError(err, guard);
      }
      if (chunk.done) {
        buffer += decoder.decode();
        streamEnded = true;
        break;
      }
      guard.touch();
      buffer += decoder.decode(chunk.value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (let i = 0; i < blocks.length; i++) {
        handle(blocks[i]);
        if (finished) {
          afterDone = [...blocks.slice(i + 1), buffer].join("\n\n");
          break;
        }
      }
    }
    if (!finished && buffer.trim()) {
      handle(buffer);
      if (finished) afterDone = "";
    }
  } finally {
    if (!finished) reader.cancel().catch(() => {});
  }
  if (finished) {
    if (streamEnded) reader.cancel().catch(() => {});
    else readSuggestionsAfterDone(reader, decoder, afterDone, handlers);
  }

  if (!result) throw new ChatStreamError("interrupted");
  return result;
}

export async function runDocumentResearch(
  documentId: string,
  query: string,
  jurisdiction?: string,
  history: ConversationTurn[] = [],
): Promise<ResearchResponse> {
  return apiFetch(`${researchServiceUrl()}/api/v1/research/document/${documentId}`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      query,
      jurisdiction: jurisdiction || null,
      scope: "document",
      history,
    }),
  });
}

export interface ReadAloudStream {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  sampleRate: number;
}

export async function streamReadAloud(
  text: string,
  options?: { signal?: AbortSignal; language?: string; rewriteForSpeech?: boolean },
): Promise<ReadAloudStream> {
  const res = await authorizedFetch(`${researchServiceUrl()}/api/v1/research/tts/stream`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      text,
      rewrite_for_speech: options?.rewriteForSpeech ?? true,
      language: options?.language ?? "en-IN",
    }),
    signal: options?.signal,
  });
  if (!res.ok) return parseError(res);
  if (!res.body) throw new Error("No audio stream returned");

  const sampleRate = Number(res.headers.get("X-Audio-Sample-Rate") ?? 24000);
  return {
    reader: res.body.getReader(),
    sampleRate: Number.isFinite(sampleRate) ? sampleRate : 24000,
  };
}


export async function streamTranscribeAudio(
  blob: Blob,
  onToken: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const form = new FormData();
  form.append("audio", blob, "recording.webm");
  const res = await authorizedFetch(
    `${researchServiceUrl()}/api/v1/research/transcribe/stream`,
    { method: "POST", body: form, signal },
  );
  if (!res.ok) throw new Error("Transcription failed");
  if (!res.body) throw new Error("No stream");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const lines = block.split("\n");
      const eventLine = lines.find((l) => l.startsWith("event:"));
      const dataLine = lines.find((l) => l.startsWith("data:"));
      if (!eventLine || !dataLine) continue;
      const event = eventLine.slice(6).trim();
      const data = dataLine.slice(5).trim();
      if (event === "token") {
        const { text } = JSON.parse(data) as { text: string };
        onToken(text);
      } else if (event === "error") {
        throw new Error("Transcription failed");
      }
    }
  }
}

export async function fetchMarketplaceLawyers(params: {
  query?: string;
  practiceArea?: string;
  city?: string;
  verified?: boolean;
} = {}): Promise<RankedMarketplaceLawyer[]> {
  const qs = new URLSearchParams();
  if (params.query) qs.set("query", params.query);
  if (params.practiceArea) qs.set("practice_area", params.practiceArea);
  if (params.city) qs.set("city", params.city);
  qs.set("verified", String(params.verified ?? true));
  const rows = await apiFetch<RankedMarketplaceLawyer[]>(
    `${marketplaceServiceUrl()}/api/v1/lawyers?${qs.toString()}`,
  );
  track(AnalyticsEvents.LAWYER_SEARCH_COMPLETED, {
    result_count_bucket: bucketCount(rows.length),
    filter_applied: Boolean(params.query || params.practiceArea || params.city),
  });
  return rows;
}

/** Advocates who fit a case (the "Change" sheet re-runs Saarthi's match with corrected details). */
export async function matchAdvocates(
  caseProfile: Partial<MatchedCase> & { summary?: string },
  options: { seed?: string | null; limit?: number } = {},
): Promise<AdvocateMatchResult> {
  return apiFetch<AdvocateMatchResult>(`${marketplaceServiceUrl()}/api/v1/lawyers/match`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ case: caseProfile, seed: options.seed ?? null, limit: options.limit ?? 3 }),
  });
}

/** What this client would pay to book this advocate (their first consultation is free). */
export async function getBookingQuote(lawyerId: string): Promise<BookingQuote> {
  return apiFetch<BookingQuote>(
    `${marketplaceServiceUrl()}/api/v1/appointments/quote?lawyer_id=${encodeURIComponent(lawyerId)}`,
    { headers: authHeaders() },
  );
}

export async function bookAppointment(body: {
  lawyer_id: string;
  date: string;
  time_slot: string;
  matter_summary: string;
  source?: "ai_match" | "manual";
  citizen_name?: string;
  case_id?: string | null;
}): Promise<AppointmentRecord> {
  return apiFetch<AppointmentRecord>(`${marketplaceServiceUrl()}/api/v1/appointments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

export async function listAppointments(): Promise<AppointmentRecord[]> {
  return apiFetch<AppointmentRecord[]>(`${marketplaceServiceUrl()}/api/v1/appointments`);
}

export async function listAppointmentsByCaseId(caseId: string): Promise<AppointmentRecord[]> {
  return apiFetch<AppointmentRecord[]>(
    `${marketplaceServiceUrl()}/api/v1/appointments?case_id=${encodeURIComponent(caseId)}`,
  );
}

export async function getAppointment(id: string): Promise<AppointmentRecord> {
  return apiFetch<AppointmentRecord>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}`);
}

export async function getAppointmentJoinState(id: string): Promise<JoinStateDto> {
  return apiFetch<JoinStateDto>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/join-state`);
}

export async function confirmAppointment(id: string): Promise<AppointmentRecord> {
  return apiFetch<AppointmentRecord>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/confirm`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function cancelAppointment(id: string): Promise<AppointmentRecord> {
  const result = await apiFetch<AppointmentRecord>(
    `${marketplaceServiceUrl()}/api/v1/appointments/${id}/cancel`,
    {
      method: "POST",
      headers: authHeaders(),
    },
  );
  track(AnalyticsEvents.APPOINTMENT_CANCELLED, { booking_status: "cancelled" });
  return result;
}

export async function rejectAppointment(id: string, reason: string): Promise<AppointmentRecord> {
  return apiFetch<AppointmentRecord>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/reject`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
}

export async function fetchRoomToken(id: string): Promise<RoomTokenResponse> {
  try {
    return await apiFetch<RoomTokenResponse>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/room-token`, {
      method: "POST",
      headers: authHeaders(),
    });
  } catch (err) {
    const message = (err as Error).message ?? "";
    if (message.includes("503") || message.toLowerCase().includes("livekit")) {
      return { token: null, url: null, room: `apt-${id}`, configured: false, mode: "polling" };
    }
    throw err;
  }
}

export async function listAppointmentMessages(id: string, after?: string): Promise<AppointmentMessage[]> {
  const qs = after && !after.startsWith("tmp-") ? `?after=${encodeURIComponent(after)}` : "";
  return apiFetch<AppointmentMessage[]>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/messages${qs}`);
}

export async function postAppointmentMessage(id: string, body: string): Promise<AppointmentMessage> {
  return apiFetch<AppointmentMessage>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/messages`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ body }),
  });
}

export async function reactAppointmentMessage(
  appointmentId: string,
  messageId: string,
  emoji: string,
): Promise<{ id: string; reactions: Record<string, string[]> }> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${appointmentId}/messages/${messageId}/reactions`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ emoji }),
  });
}

export async function summonAppointmentOpponent(id: string): Promise<JoinStateDto> {
  return apiFetch<JoinStateDto>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/summon`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function dismissAppointmentSummon(id: string): Promise<JoinStateDto> {
  return apiFetch<JoinStateDto>(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/summon/dismiss`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function leaveAppointment(id: string): Promise<{ ok: boolean }> {
  const result = await apiFetch<{ ok: boolean }>(
    `${marketplaceServiceUrl()}/api/v1/appointments/${id}/leave`,
    {
      method: "POST",
      headers: authHeaders(),
    },
  );
  track(AnalyticsEvents.CONSULTATION_COMPLETED, { completion_status: "left" });
  return result;
}

export async function fetchAppointmentTranscript(
  id: string,
): Promise<{ appointment: AppointmentRecord; messages: AppointmentMessage[] }> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/transcript`);
}

export async function markAppointmentRead(id: string, messageId?: string): Promise<void> {
  const qs = messageId ? `?message_id=${messageId}` : "";
  await apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/read${qs}`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function postAppointmentTyping(id: string, on = true): Promise<void> {
  await apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/typing`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ on }),
  });
}

export async function uploadAppointmentAttachment(
  id: string,
  file: File,
  opts: { caption?: string; kind?: "document" | "image" | "screenshot" | "voice" } = {},
): Promise<AppointmentMessage> {
  const form = new FormData();
  form.append("file", file);
  form.append("caption", opts.caption ?? "");
  form.append("kind", opts.kind ?? (file.type.startsWith("image/") ? "image" : "document"));
  const res = await authorizedFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/attachments`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) return parseError(res);
  return res.json();
}

export async function fetchAppointmentAttachmentBlob(appointmentId: string, attachmentId: string): Promise<Blob> {
  const res = await authorizedFetch(
    `${marketplaceServiceUrl()}/api/v1/appointments/${appointmentId}/attachments/${attachmentId}`,
  );
  if (!res.ok) return parseError(res);
  return res.blob();
}

export async function recordAppointmentCallEvent(
  id: string,
  type: "started" | "ended",
  talkSeconds = 0,
): Promise<void> {
  await apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/call-event`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ type, talk_seconds: talkSeconds }),
  });
}

export async function ringAppointmentCall(
  id: string,
  mode: "audio" | "video",
): Promise<import("@/lib/appointment-types").IncomingCallPayload> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/call/ring`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ mode }),
  });
}

export async function respondAppointmentCall(
  id: string,
  callId: string,
  action: "accept" | "decline",
): Promise<import("@/lib/appointment-types").IncomingCallPayload> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/call/respond`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ call_id: callId, action }),
  });
}

export async function cancelAppointmentCall(
  id: string,
  callId: string,
): Promise<import("@/lib/appointment-types").IncomingCallPayload> {
  const result = await apiFetch<import("@/lib/appointment-types").IncomingCallPayload>(
    `${marketplaceServiceUrl()}/api/v1/appointments/${id}/call/cancel`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ call_id: callId }),
    },
  );
  track(AnalyticsEvents.CONSULTATION_CANCELLED, { consultation_mode: "video_chat" });
  return result;
}

export interface LawyerListingInput {
  full_name?: string;
  bar_council_id?: string | null;
  practice_areas?: string[];
  jurisdictions?: string[];
  languages?: string[];
  city?: string;
  pincode?: string;
  location_state?: string;
  years_experience?: number;
  hourly_rate?: number | null;
  bio?: string;
}

/** Admin: an advocate's listing, or null when they haven't created one yet. */
export async function adminGetLawyerListing(userId: string): Promise<RankedMarketplaceLawyer | null> {
  const url = `${marketplaceServiceUrl()}/api/v1/admin/lawyers/by-user/${userId}`;
  const res = await authorizedFetch(url, { headers: authHeaders() });
  if (res.status === 404) return null;
  if (!res.ok) return parseError(res);
  return (await res.json()) as RankedMarketplaceLawyer;
}

/** A listing save the server rejected, with a message per API field (e.g. `pincode`). */
export class ListingValidationError extends Error {
  constructor(
    message: string,
    readonly fields: Record<string, string>,
  ) {
    super(message);
    this.name = "ListingValidationError";
  }
}

/** A 422 from the listing endpoints → per-field messages (`detail.fields`, or pydantic's `loc`). */
async function listingValidationError(res: Response): Promise<ListingValidationError> {
  let detail: unknown = null;
  try {
    detail = ((await res.json()) as { detail?: unknown }).detail;
  } catch {
    /* fall through to a generic message */
  }
  const fields: Record<string, string> = {};
  let message = "Some details need attention.";
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const d = detail as { message?: string; fields?: Record<string, string> };
    if (d.message) message = d.message;
    Object.assign(fields, d.fields ?? {});
  } else if (Array.isArray(detail)) {
    // Request-format errors from the API (e.g. a malformed pincode).
    for (const item of detail as { loc?: (string | number)[]; msg?: string }[]) {
      const key = item.loc?.[item.loc.length - 1];
      if (typeof key === "string") fields[key] = item.msg ?? "Check this value.";
    }
  }
  return new ListingValidationError(message, fields);
}

async function putListing(url: string, body: LawyerListingInput): Promise<RankedMarketplaceLawyer> {
  const res = await authorizedFetch(url, { method: "PUT", headers: authHeaders(), body: JSON.stringify(body) });
  if (res.status === 422) throw await listingValidationError(res);
  if (!res.ok) return parseError(res);
  return (await res.json()) as RankedMarketplaceLawyer;
}

/** Admin: complete or correct an advocate's listing (never changes verification). */
export async function adminSaveLawyerListing(
  userId: string,
  body: LawyerListingInput,
): Promise<RankedMarketplaceLawyer> {
  return putListing(`${marketplaceServiceUrl()}/api/v1/admin/lawyers/by-user/${userId}/listing`, body);
}

export async function getMyLawyerListing(): Promise<RankedMarketplaceLawyer> {
  return apiFetch<RankedMarketplaceLawyer>(`${marketplaceServiceUrl()}/api/v1/lawyers/me`);
}

export async function upsertMyLawyerListing(
  body: LawyerListingInput,
): Promise<RankedMarketplaceLawyer> {
  return putListing(`${marketplaceServiceUrl()}/api/v1/lawyers/me`, body);
}

/** Make sure an advocate has a listing, named after the account until they
 *  choose a name. A chosen name is checked against the Bar Council record,
 *  so a login never overwrites it. */
export async function syncAdvocateListing(): Promise<void> {
  const user = getStoredUser();
  if (!user?.roles.includes("advocate")) return;
  try {
    const listing = await getMyLawyerListing();
    const name = (listing.full_name ?? "").trim();
    if ((!name || name.toLowerCase() === "advocate") && user.full_name?.trim()) {
      await upsertMyLawyerListing({ full_name: user.full_name });
    }
  } catch {
    /* marketplace may be offline during login */
  }
}

export async function adminListAppointments(params: {
  status?: string;
  search?: string;
  emergency?: string;
  live?: boolean;
} = {}): Promise<{
  items: AppointmentRecord[];
  live_matrix?: AppointmentRecord[];
  counts: Record<string, number>;
  emergency_counts?: Record<string, number>;
  total: number;
  live_total?: number;
}> {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.search) qs.set("search", params.search);
  if (params.emergency) qs.set("emergency", params.emergency);
  if (params.live) qs.set("live", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments${suffix}`);
}

export async function adminGetAppointment(id: string): Promise<{
  appointment: AppointmentRecord;
  messages: AppointmentMessage[];
  events: { id: string; type: string; actor_user_id: string | null; payload: Record<string, unknown>; created_at: string | null }[];
}> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}`);
}

export async function adminForceCancelAppointment(id: string, reason: string): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/force-cancel`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ reason }),
  });
}

export async function adminForceCompleteAppointment(id: string, reason: string): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/force-complete`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ reason }),
  });
}

export async function requestAppointmentEmergency(id: string, reason: string): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/emergency`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ reason }),
  });
}

export async function resolveAppointmentEmergency(id: string): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/appointments/${id}/emergency/resolve`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function adminAckEmergency(id: string): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/emergency/ack`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function adminResolveEmergency(id: string): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/emergency/resolve`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function adminSetPriority(id: string, priority: "normal" | "urgent" | "emergency"): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/priority`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ priority }),
  });
}

export async function adminExtendAppointment(id: string, minutes: number): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/extend`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ minutes }),
  });
}

export async function adminReassignAppointment(
  id: string,
  lawyerId: string,
  reason?: string,
): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/reassign`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ lawyer_id: lawyerId, reason: reason || undefined }),
  });
}

export async function adminSystemMessage(id: string, body: string): Promise<AppointmentMessage> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/system-message`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ body }),
  });
}

export async function adminForceSummon(id: string): Promise<JoinStateDto> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/force-summon`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function adminKickParticipant(
  id: string,
  target: "citizen" | "lawyer",
  reason?: string,
): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/moderate/kick`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ target, reason: reason ?? "" }),
  });
}

export async function adminSuspendParticipant(
  id: string,
  target: "citizen" | "lawyer",
  minutes: 5 | 15 | 30,
  reason: string,
): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/moderate/suspend`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ target, minutes, reason }),
  });
}

export async function adminUnsuspendParticipant(
  id: string,
  target: "citizen" | "lawyer",
): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/moderate/unsuspend`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ target }),
  });
}

export async function adminAllowRejoinParticipant(
  id: string,
  target: "citizen" | "lawyer",
): Promise<AppointmentRecord> {
  return adminUnsuspendParticipant(id, target);
}

export async function adminSessionHealth(id: string): Promise<SessionHealth> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/session-health`);
}

export async function adminObserveToken(id: string): Promise<RoomTokenResponse> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/observe-token`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function adminResetCall(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/call/reset`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function adminSetDuration(
  id: string,
  body: { scheduled_end_at?: string; minutes_delta?: number },
): Promise<AppointmentRecord> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/duration`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

export async function adminAppointmentLogs(
  id: string,
  params: { page?: number; size?: number; type?: string } = {},
): Promise<ActivityLogPage> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.size) qs.set("size", String(params.size));
  if (params.type) qs.set("type", params.type);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/appointments/${id}/logs${suffix}`);
}

export async function adminListLawyers(): Promise<RankedMarketplaceLawyer[]> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/lawyers`);
}

export async function adminSetLawyerVerified(
  lawyerId: string,
  isVerified: boolean,
): Promise<RankedMarketplaceLawyer> {
  return apiFetch(`${marketplaceServiceUrl()}/api/v1/admin/lawyers/${lawyerId}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({ is_verified: isVerified }),
  });
}

export async function getWalletBalance(): Promise<WalletBalance> {
  return apiFetch<WalletBalance>(`${billingServiceUrl()}/api/v1/wallet/me`, {
    headers: authHeaders(),
  });
}

export async function topUpWallet(
  amount: number,
  description = "Manual top-up",
): Promise<WalletTransaction> {
  return apiFetch<WalletTransaction>(`${billingServiceUrl()}/api/v1/wallet/me/top-up`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ amount, description }),
  });
}

export async function listWalletTransactions(
  page = 1,
  size = 20,
): Promise<WalletTransactionList> {
  return apiFetch<WalletTransactionList>(
    `${billingServiceUrl()}/api/v1/wallet/me/transactions?page=${page}&size=${size}`,
    { headers: authHeaders() },
  );
}

export async function adminListWallets(page = 1, size = 20): Promise<WalletListResponse> {
  return apiFetch<WalletListResponse>(
    `${billingServiceUrl()}/api/v1/wallet/admin/wallets?page=${page}&size=${size}`,
    { headers: authHeaders() },
  );
}

export async function adminGetUserTransactions(
  userId: string,
  page = 1,
  size = 20,
): Promise<WalletTransactionList> {
  return apiFetch<WalletTransactionList>(
    `${billingServiceUrl()}/api/v1/wallet/admin/${userId}/transactions?page=${page}&size=${size}`,
    { headers: authHeaders() },
  );
}

export async function adminAdjustWallet(
  userId: string,
  body: { amount: number; type: "credit" | "debit"; reason: string },
): Promise<WalletTransaction> {
  return apiFetch<WalletTransaction>(
    `${billingServiceUrl()}/api/v1/wallet/admin/${userId}/adjust`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(body),
    },
  );
}

// ── Case Service ─────────────────────────────────────────────────────────────

export async function createCase(data: {
  title: string;
  description?: string;
  case_number?: string;
  court?: string;
  jurisdiction?: string;
  practice_area?: string;
  status?: string;
  source?: string;
  session_id?: string | null;
  ai_brief?: Record<string, unknown>;
}): Promise<LegalCase> {
  return apiFetch<LegalCase>(`${caseServiceUrl()}/api/v1/cases`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(data),
  });
}

export async function listCasesApi(
  status?: CaseStatus | null,
  page = 1,
  size = 20,
): Promise<Page<LegalCase>> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (status) params.set("status_filter", status);
  return apiFetch<Page<LegalCase>>(`${caseServiceUrl()}/api/v1/cases?${params}`, {
    headers: authHeaders(),
  });
}

export async function listCasesSharedWithMe(
  page = 1,
  size = 20,
): Promise<Page<LegalCase>> {
  return apiFetch<Page<LegalCase>>(
    `${caseServiceUrl()}/api/v1/cases/shared-with-me?page=${page}&size=${size}`,
    { headers: authHeaders() },
  );
}

export async function getCaseApi(id: string): Promise<LegalCase> {
  return apiFetch<LegalCase>(`${caseServiceUrl()}/api/v1/cases/${id}`, {
    headers: authHeaders(),
  });
}

export async function updateCaseApi(
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    case_number: string;
    court: string;
    jurisdiction: string;
    practice_area: string;
    status: string;
    ai_brief: Record<string, unknown>;
  }>,
): Promise<LegalCase> {
  return apiFetch<LegalCase>(`${caseServiceUrl()}/api/v1/cases/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
}

export async function shareCase(
  id: string,
  lawyerUserId: string,
  message = "",
): Promise<CaseShare> {
  return apiFetch<CaseShare>(`${caseServiceUrl()}/api/v1/cases/${id}/share`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ lawyer_user_id: lawyerUserId, message }),
  });
}

export async function revokeShare(id: string, lawyerUserId: string): Promise<void> {
  return apiFetch<void>(
    `${caseServiceUrl()}/api/v1/cases/${id}/share/${lawyerUserId}`,
    { method: "DELETE", headers: authHeaders() },
  );
}

export async function extractCaseBrief(sessionId: string): Promise<CaseBriefExtraction> {
  return apiFetch<CaseBriefExtraction>(
    `${researchServiceUrl()}/api/v1/research/sessions/${sessionId}/extract-case`,
    { method: "POST", headers: authHeaders() },
  );
}

export interface NotificationApiItem {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  action_url: string | null;
  is_read: boolean;
  created_at: string;
}

export async function listNotifications(): Promise<NotificationApiItem[]> {
  return apiFetch<NotificationApiItem[]>(`${authServiceUrl()}/api/v1/notifications`);
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiFetch<void>(`${authServiceUrl()}/api/v1/notifications/${id}/read`, {
    method: "PATCH",
    headers: authHeaders(),
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiFetch<void>(`${authServiceUrl()}/api/v1/notifications/mark-all-read`, {
    method: "POST",
    headers: authHeaders(),
  });
}

// ── Admin Saarthi Chat Ops ────────────────────────────────────────────────────

export async function adminGetChatStats(): Promise<AdminChatStats> {
  return apiFetch(`${authServiceUrl()}/api/v1/admin/conversations/stats`, {
    headers: authHeaders(),
  });
}

export async function adminListChatUsers(
  page = 1,
  size = 20,
  search?: string,
): Promise<Page<AdminChatUserSummary>> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (search) params.set("search", search);
  return apiFetch(`${authServiceUrl()}/api/v1/admin/conversations/users?${params}`, {
    headers: authHeaders(),
  });
}

export async function adminListAllConversations(
  page = 1,
  size = 20,
  opts?: { search?: string; userId?: string },
): Promise<Page<AdminConversationSummary>> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (opts?.search) params.set("search", opts.search);
  if (opts?.userId) params.set("user_id", opts.userId);
  return apiFetch(`${authServiceUrl()}/api/v1/admin/conversations?${params}`, {
    headers: authHeaders(),
  });
}

export async function adminListUserConversations(
  userId: string,
): Promise<AdminConversationSummary[]> {
  return apiFetch(`${authServiceUrl()}/api/v1/admin/conversations/users/${userId}`, {
    headers: authHeaders(),
  });
}

export async function adminGetConversation(id: string): Promise<AdminConversationDetail> {
  return apiFetch(`${authServiceUrl()}/api/v1/admin/conversations/${id}`, {
    headers: authHeaders(),
  });
}

export async function adminUpdateConversation(
  id: string,
  body: AdminConversationPatch,
): Promise<AdminConversationDetail> {
  return apiFetch(`${authServiceUrl()}/api/v1/admin/conversations/${id}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

export async function adminDeleteConversation(id: string): Promise<void> {
  await apiFetch<void>(`${authServiceUrl()}/api/v1/admin/conversations/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
}

