export interface AuthUser {
  user_id: string;
  email: string;
  full_name: string;
  roles: string[];
  permissions: string[];
  is_active?: boolean;
  created_at?: string | null;
  avatar_url?: string | null;
}

export interface CitizenProfile {
  full_name: string;
  email: string;
  phone?: string | null;
  date_of_birth?: string | null;
  address?: string | null;
  avatar_url?: string | null;
}

export interface CitizenProfileInput {
  full_name?: string;
  phone?: string | null;
  date_of_birth?: string | null;
  address?: string | null;
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface AuthResponse {
  user: AuthUser;
  tokens: Tokens;
}

export interface GoogleNeedsRoleResponse {
  status: "needs_role";
  onboarding_token: string;
  email: string;
  full_name: string;
  picture?: string | null;
}

export type GoogleAuthResult = AuthResponse | GoogleNeedsRoleResponse;

export function isGoogleNeedsRole(
  result: GoogleAuthResult,
): result is GoogleNeedsRoleResponse {
  return (
    typeof result === "object" &&
    result !== null &&
    "onboarding_token" in result &&
    !("tokens" in result)
  );
}

export interface Page<T> {
  items: T[];
  page: number;
  size: number;
  total: number;
  pages: number;
}

export interface Category {
  folder: string;
  doc_type: string;
  jurisdiction: string;
  purpose: string;
  answers_for: string[];
  pdf_examples: string[];
  recommended_min_pdfs: number;
  recommended_optimal_pdfs: number;
  ingestion_tips: string;
}

export interface KnowledgeDocument {
  document_id: string;
  title: string;
  doc_type: string;
  jurisdiction: string | null;
  chunk_count: number;
  status: string;
  source_uri?: string | null;
  content_hash?: string | null;
  indexed_at?: string | null;
}

export interface IngestionResult {
  document_id: string;
  title: string;
  doc_type: string;
  jurisdiction: string | null;
  chunk_count: number;
  page_count: number | null;
  citations: string[];
  status: string;
  chunks_embedded?: number;
}

export interface UserDocument {
  document_id: string;
  title: string;
  filename?: string | null;
  doc_type?: string | null;
  status: string;
  page_count?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface IngestionJob {
  job_id: string;
  status: "pending" | "processing" | "indexed" | "failed" | string;
  title: string;
  doc_type: string;
  document_id: string | null;
  chunk_count: number;
  error: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export type UploadDocumentResponse =
  | { kind: "result"; data: IngestionResult }
  | { kind: "job"; data: IngestionJob };

export interface KnowledgeGraphNode {
  id: string;
  label: string;
  type: "Document" | "Reference" | string;
  doc_type?: string | null;
  jurisdiction?: string | null;
  document_id?: string | null;
  key?: string | null;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
}

export interface KnowledgeGraphStats {
  documents: number;
  references: number;
  citations: number;
}

export interface KnowledgeGraph {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  stats: KnowledgeGraphStats;
}

export interface RetrievedSource {
  chunk_id: string;
  document_id: string;
  title?: string | null;
  doc_type?: string | null;
  jurisdiction?: string | null;
  citation?: string | null;
  section?: string | null;
  content: string;
  score: number;
  retrieval: string;
}

export interface Citation {
  marker: string;
  title?: string | null;
  citation?: string | null;
  document_id: string;
  section?: string | null;
}

export interface ConfidenceBreakdown {
  retrieval_strength: number;
  source_agreement: number;
  coverage: number;
  overall: number;
}

export interface JurisdictionResult {
  country: string;
  level: string;
  region?: string | null;
  confidence: number;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface WebImageResult {
  title: string;
  image_url: string;
  source_url: string;
  caption: string;
}

export interface DraftPayload {
  title: string;
  document_type: string;
  content: string;
}

export interface ResearchResponse {
  query: string;
  intent: string;
  jurisdiction: JurisdictionResult;
  answer: string;
  sources: RetrievedSource[];
  web_sources: WebSearchResult[];
  web_images: WebImageResult[];
  suggestions: string[];
  citations: Citation[];
  confidence: ConfidenceBreakdown;
  trace: string[];
  specialist_payload: Record<string, unknown>;
  disclaimer: string;
}

export interface LawyerProfile {
  id: string;
  slug?: string | null;
  user_id?: string;
  full_name: string;
  bar_council_id: string;
  practice_areas: string[];
  city: string;
  jurisdictions: string[];
  languages: string[];
  years_experience: number;
  rating: number;
  review_count: number;
  verified: boolean;
  hourly_rate_inr: number | null;
  bio: string;
  photo_url?: string | null;
}

/** Why an advocate fits a case — facts only (practice area, place, court, language). */
export interface MatchReason {
  kind: "area" | "location" | "court" | "language";
  value: string;
  /** area: exact | related · location: city | state | other | unknown */
  level?: string | null;
}

/** The client's case as matched (normalised to the shared practice-area list). */
export interface MatchedCase {
  practice_area: string | null;
  sub_issue: string;
  state: string | null;
  city: string | null;
  forum: string | null;
  language: string | null;
  urgency: string | null;
}

/** Closest location among the advocates shown; "none" when nobody fits. */
export type MatchScope = "city" | "state" | "unknown" | "other" | "none";

/** An advocate shown for a case: no score, no "recommended" flag — just facts and reasons. */
export interface AdvocateMatch {
  id: string;
  slug?: string | null;
  full_name: string;
  bar_council_id: string | null;
  practice_areas: string[];
  jurisdictions: string[];
  city: string;
  location_state: string;
  languages: string[];
  years_experience: number;
  hourly_rate: number | null;
  is_verified: boolean;
  photo_url?: string | null;
  bio: string;
  location_match: string;
  reasons: MatchReason[];
  reasons_text: string;
}

export interface AdvocateMatchResult {
  case: MatchedCase;
  scope: MatchScope;
  advocates: AdvocateMatch[];
}

/** A booking Saarthi prepared — the client checks it and taps Confirm; nothing is booked until then. */
export interface BookingProposal {
  lawyer_id: string;
  lawyer_name: string;
  date: string;
  time_slot: string;
  matter_summary: string;
  citizen_name: string;
  fee: number | null;
  first_free: boolean;
  amount_due: number | null;
  /** Saved with the chat once the client booked it, so Confirm is never offered twice. */
  booked?: "confirmed" | "requested" | null;
}

export interface BookingQuote {
  lawyer_id: string;
  lawyer_name: string;
  fee: number;
  first_free: boolean;
  amount_due: number;
}

export interface LawyerMatchResult {
  id: string;
  slug?: string;
  full_name: string;
  bar_council_id: string | null;
  practice_areas: string[];
  city?: string;
  jurisdictions: string[];
  years_experience: number;
  languages: string[];
  rating: number;
  rating_count: number;
  hourly_rate: number | null;
  is_verified: boolean;
  summary: string;
  match_score: number;
  ai_recommended: boolean;
  verification_data?: Record<string, string> | null;
  verified_at?: string | null;
  /** In the advocate listing (verified + consultation fee). */
  listed?: boolean;
  /** Why not listed: "verification" | "consultation_fee". */
  missing_for_listing?: string[];
  /** Why not in AI recommendations: "practice_areas" | "jurisdictions" | "years_experience" | "bio" | "consultation_fee". */
  missing_for_matching?: string[];
  /** Mandatory details not yet on the listing (API field names). */
  missing_required?: string[];
  /** Office state (from the pincode) — decides which Bar Council checks the enrolment. */
  location_state?: string;
}

export interface VerifyResult {
  lawyer_id: string;
  /** needs_review: the record couldn't be confirmed automatically (name differs, or not on the
   *  council's published lists yet) — an admin decides. rejected: an admin turned it down. */
  status: "success" | "needs_review" | "failed" | "error" | "rejected";
  message: string;
  is_verified: boolean;
  verified_at: string | null;
  data: Record<string, string> | null;
}

export type AppointmentStatus =
  | "requested"
  | "confirmed"
  | "live"
  | "completed"
  | "expired"
  | "cancelled"
  | "no_show";

export type AppointmentJoinState = "upcoming" | "joinable" | "expired";

export interface ConsultationBooking {
  id: string;
  lawyer_id: string;
  lawyer_name: string;
  lawyer_slug?: string | null;
  citizen_user_id?: string;
  lawyer_user_id?: string;
  citizen_name?: string;
  counterpart_name?: string;
  date: string;
  time_slot: string;
  scheduled_at?: string | null;
  scheduled_end_at?: string | null;
  matter_summary: string;
  status: AppointmentStatus;
  source?: string;
  join_state?: AppointmentJoinState;
  seconds_until_start?: number;
  seconds_until_end?: number;
  opponent_present?: boolean;
  pending_summon?: boolean;
  created_at: string;
  metrics?: Record<string, unknown>;
}

export interface AppointmentMessage {
  id: string;
  sender_user_id: string;
  sender_role: "citizen" | "lawyer" | string;
  body: string;
  created_at: string;
  reactions: Record<string, string[]>;
}

export interface JoinState {
  appointment_id: string;
  join_state: AppointmentJoinState;
  seconds_until_start: number;
  seconds_until_end: number;
  opponent_present: boolean;
  pending_summon: boolean;
  status: AppointmentStatus;
  scheduled_at: string | null;
  scheduled_end_at: string | null;
}

export interface RoomToken {
  url: string;
  token: string;
  room: string;
}

export type TransactionType =
  | "TOP_UP"
  | "CHATBOT_USAGE"
  | "APPOINTMENT_BOOKING"
  | "APPOINTMENT_REFUND"
  | "ADVOCATE_EARNING"
  | "ADMIN_CREDIT"
  | "ADMIN_DEBIT";

export interface WalletBalance {
  user_id: string;
  balance: string;
  currency: string;
}

export interface WalletTransaction {
  id: string;
  wallet_id: string;
  user_id: string;
  transaction_type: TransactionType;
  amount: string;
  balance_after: string;
  description: string;
  reference_id: string | null;
  created_at: string;
}

export interface WalletTransactionList {
  items: WalletTransaction[];
  total: number;
  page: number;
  size: number;
}

export interface WalletListResponse {
  items: WalletBalance[];
  total: number;
  page: number;
  size: number;
}

export type CaseStatus = "draft" | "open" | "in_progress" | "closed";
export type CaseSource = "manual" | "saarthi";

export interface CaseTimelineEvent {
  id: string;
  label: string;
  description: string;
  at: string;
}

export interface AiBrief {
  problem_summary?: string;
  key_facts?: string[];
  parties?: {
    client?: { name?: string; role?: string };
    opponent?: { name?: string; type?: string };
  };
  jurisdiction?: string;
  practice_area?: string;
  legal_issues?: string[];
  recommended_actions?: string[];
  urgency?: "low" | "medium" | "high";
  extracted_at?: string;
  session_id?: string;
}

export interface LegalCase {
  id: string;
  owner_id?: string;
  title: string;
  description: string;
  case_number: string;
  court: string;
  jurisdiction: string;
  practice_area: string;
  status: CaseStatus;
  source?: CaseSource;
  session_id?: string | null;
  ai_brief?: AiBrief;
  created_at: string;
  updated_at: string;
  timeline: CaseTimelineEvent[];
  linked_appointment_id?: string | null;
}

export interface CaseShare {
  id: string;
  case_id: string;
  shared_by_user_id: string;
  lawyer_user_id: string;
  message: string;
  shared_at: string;
  revoked_at: string | null;
}

export interface CaseBriefExtraction {
  case_title: string;
  problem_summary: string;
  key_facts: string[];
  parties: {
    client?: { name?: string; role?: string };
    opponent?: { name?: string; type?: string };
  };
  jurisdiction: string | null;
  practice_area: string | null;
  legal_issues: string[];
  recommended_actions: string[];
  urgency: "low" | "medium" | "high";
  confidence: number;
}

export interface AdminChatStats {
  usersWithChats: number;
  totalConversations: number;
  totalMessages: number;
  messagesToday: number;
}

export interface AdminChatUserSummary {
  userId: string;
  email: string;
  fullName: string;
  roles: string[];
  conversationCount: number;
  totalMessages: number;
  lastActivity: string | null;
}

export interface AdminConversationSummary {
  id: string;
  userId: string;
  title: string;
  messageCount: number;
  pinned: boolean;
  jurisdiction: string | null;
  matterType: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  userEmail?: string;
  userName?: string;
  userRoles?: string[];
}

export interface AdminConversationDetail extends AdminConversationSummary {
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: string;
    research?: ResearchResponse;
    attachments?: Array<{ id: string; name: string; size: number; contentType: string }>;
    revealedChars?: number;
  }>;
  documentId: string | null;
  attachedDocuments: Array<{ id: string; name: string; size?: number; contentType?: string }>;
  draftCaseId: string | null;
  user: {
    id: string;
    email: string;
    fullName: string;
    roles: string[];
  };
}

export interface AdminConversationPatch {
  title?: string;
  pinned?: boolean;
  jurisdiction?: string | null;
  matter_type?: string | null;
  draft_case_id?: string | null;
  messages?: AdminConversationDetail["messages"];
  attached_documents?: AdminConversationDetail["attachedDocuments"];
}
