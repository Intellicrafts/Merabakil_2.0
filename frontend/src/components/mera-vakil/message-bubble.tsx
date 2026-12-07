"use client";

import Link from "next/link";
import { memo, useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { AlertCircle, Pencil, RotateCcw, X } from "lucide-react";

import { AnswerToolbar } from "@/components/mera-vakil/answer-toolbar";
import { AssistantSkeleton } from "@/components/mera-vakil/assistant-skeleton";
import { ChatFileCard, fileKind } from "@/components/mera-vakil/chat-file-card";
import { CLARITY_MASK } from "@/lib/analytics/clarity-mask";
import { fetchDocumentFile } from "@/lib/api";
import { SaarthiMark } from "@/components/mera-vakil/saarthi-mark";
import { DocumentPreviewDialog, type PreviewTarget } from "@/components/mera-vakil/document-preview-dialog";
import { AppointmentConfirmationCard } from "@/components/mera-vakil/appointment-confirmation-card";
import { DraftDocumentCard } from "@/components/mera-vakil/draft-document-card";
import { ImageGallery, toGalleryImages } from "@/components/mera-vakil/image-gallery";
import { Markdown } from "@/components/mera-vakil/markdown";
import { AdvocateMatchesPanel } from "@/components/mera-vakil/advocate-matches-panel";
import { matchesFromPayload } from "@/components/mera-vakil/advocate-match-model";
import { BookingProposalCard } from "@/components/mera-vakil/booking-proposal-card";
import { ResearchMetadataPanel, sourceAnchorId } from "@/components/mera-vakil/research-metadata-panel";
import { citedSources } from "@/lib/cited-sources";
import { Button } from "@/components/ui/button";
import type { ReadAloudStatus } from "@/hooks/use-read-aloud";
import { chatErrorMessage } from "@/lib/chat-errors";
import type { ChatMessage } from "@/lib/conversations";
import { FEATURES } from "@/lib/features";
import { useTranslation } from "@/lib/i18n";
import type { BookingProposal, DraftPayload } from "@/lib/types";

interface MessageBubbleProps {
  message: ChatMessage;
  isTyping?: boolean;
  isEditing?: boolean;
  isPending?: boolean;
  grounding?: boolean;
  onCitationClick?: (marker: string) => void;
  onStartEdit?: (messageId: string) => void;
  onCancelEdit?: () => void;
  onResendEdit?: (messageId: string, newContent: string) => void;
  readAloudStatus?: ReadAloudStatus;
  readAloudActiveId?: string | null;
  onReadAloudToggle?: (messageId: string, content: string) => void;
  onReadAloudStop?: () => void;
  caseId?: string | null;
  sessionId?: string | null;
  onProposalBooked?: (messageId: string, status: "confirmed" | "requested") => void;
  question?: string;
  streamingStatus?: string;
  /** Retry a failed answer (shown on messages with `error`). */
  onRetry?: (messageId: string) => void;
}

function UserAttachmentCard({
  file,
  onOpen,
}: {
  file: { id: string; name: string; size: number; contentType: string };
  onOpen: () => void;
}) {
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>();

  useEffect(() => {
    if (fileKind(file.name, file.contentType) !== "image") return undefined;
    let revoked: string | null = null;
    void fetchDocumentFile(file.id)
      .then((blob) => {
        revoked = URL.createObjectURL(blob);
        setThumbnailUrl(revoked);
      })
      .catch(() => undefined);
    return () => {
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [file.contentType, file.id, file.name]);

  return (
    <ChatFileCard
      name={file.name}
      size={file.size}
      contentType={file.contentType}
      tone="user"
      thumbnailUrl={thumbnailUrl}
      onOpen={onOpen}
    />
  );
}

export const MessageBubble = memo(function MessageBubble({
  message,
  isTyping,
  isEditing,
  isPending,
  grounding,
  onCitationClick,
  onStartEdit,
  onCancelEdit,
  onResendEdit,
  readAloudStatus = "idle",
  readAloudActiveId = null,
  onReadAloudToggle,
  onReadAloudStop,
  caseId,
  sessionId,
  onProposalBooked,
  question,
  streamingStatus,
  onRetry,
}: MessageBubbleProps) {
  const { t } = useTranslation();
  const [editText, setEditText] = useState(message.content);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isEditing) {
      setEditText(message.content);
      editRef.current?.focus();
      editRef.current?.select();
    }
  }, [isEditing, message.content]);

  if (message.role === "user") {
    if (isEditing) {
      return (
        <div {...CLARITY_MASK} className="flex justify-end">
          <div className="w-full max-w-[85%] space-y-2 rounded-xl border border-black/[0.08] bg-white/70 p-3 shadow-sm dark:border-white/10 dark:bg-white/5">
            <textarea
              ref={editRef}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={3}
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed focus:outline-none"
              aria-label="Edit message"
              onKeyDown={(e) => {
                if (e.key === "Escape") onCancelEdit?.();
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  if (editText.trim()) onResendEdit?.(message.id, editText.trim());
                }
              }}
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 rounded-lg px-2.5 text-xs"
                onClick={onCancelEdit}
                disabled={isPending}
              >
                <X className="mr-1 h-3 w-3" />
                {t("chat.cancelEdit")}
              </Button>
              <Button
                size="sm"
                className="h-7 rounded-lg bg-amber-800 px-3 text-xs text-white hover:bg-amber-900 dark:bg-amber-600 dark:text-white"
                onClick={() => onResendEdit?.(message.id, editText.trim())}
                disabled={isPending || !editText.trim()}
              >
                {t("chat.resend")}
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="group flex justify-end">
        <div className="relative max-w-[80%] space-y-2">
          {message.attachments && message.attachments.length > 0 && (
            <ul className="flex flex-col items-end gap-1.5">
              {message.attachments.map((file) => (
                <li key={file.id}>
                  <UserAttachmentCard file={file} onOpen={() => setPreview(file)} />
                </li>
              ))}
            </ul>
          )}
          {message.content ? (
            <div {...CLARITY_MASK} className="mv-user-bubble">
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </div>
          ) : null}
          <DocumentPreviewDialog target={preview} onClose={() => setPreview(null)} />
          {onStartEdit && !isPending && (
            <button
              type="button"
              onClick={() => onStartEdit(message.id)}
              className="absolute -left-8 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-all hover:bg-black/[0.05] hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 dark:hover:bg-white/10 [@media(hover:none)]:opacity-60"
              aria-label={t("chat.editMessage")}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <AssistantBubble
      message={message}
      isTyping={isTyping}
      grounding={grounding}
      onCitationClick={onCitationClick}
      readAloudStatus={readAloudStatus}
      readAloudActiveId={readAloudActiveId}
      onReadAloudToggle={onReadAloudToggle}
      onReadAloudStop={onReadAloudStop}
      caseId={caseId}
      sessionId={sessionId}
      onProposalBooked={onProposalBooked}
      question={question}
      streamingStatus={streamingStatus}
      onRetry={onRetry}
    />
  );
});

function AssistantBubble({
  message,
  isTyping,
  grounding,
  onCitationClick,
  readAloudStatus = "idle",
  readAloudActiveId = null,
  onReadAloudToggle,
  onReadAloudStop,
  caseId,
  sessionId,
  onProposalBooked,
  question,
  streamingStatus,
  onRetry,
}: Omit<MessageBubbleProps, "isEditing" | "isPending" | "onStartEdit" | "onCancelEdit" | "onResendEdit">) {
  const { t } = useTranslation();
  const [groundingOpen, setGroundingOpen] = useState(false);
  const research = message.research;
  const cited = research ? citedSources(research) : null;
  const stillTyping = Boolean(isTyping);
  const revealedChars = message.revealedChars ?? message.content.length;
  const liveContent = stillTyping ? message.content.slice(0, revealedChars) : message.content;
  // Markdown is re-parsed while streaming; deferring keeps typing smooth on slow phones.
  const deferredContent = useDeferredValue(liveContent);
  const visibleContent = stillTyping ? deferredContent : liveContent;
  const showSkeleton = stillTyping && !message.content;

  const handleCitation = useCallback(
    (marker: string) => {
      setGroundingOpen(true);
      onCitationClick?.(marker);
      window.requestAnimationFrame(() => {
        document
          .getElementById(sourceAnchorId(message.id, marker))
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    },
    [message.id, onCitationClick],
  );
  const showAvatar = !showSkeleton;
  const matches = matchesFromPayload(research?.specialist_payload);
  const proposal = research?.specialist_payload?.booking_proposal as BookingProposal | undefined;
  // Older answers may still carry a booking Saarthi made before bookings needed the client's tap.
  const appointment = research?.specialist_payload?.appointment as Record<string, unknown> | undefined;
  const fresh = Date.now() - Date.parse(message.createdAt) < 2 * 60 * 1000;
  const draft = research?.specialist_payload?.draft as DraftPayload | undefined;
  const draftLoading = Boolean(research?.specialist_payload?.draft_loading);
  const showMetadata = !stillTyping && Boolean(message.content) && !message.error;

  if (showSkeleton) {
    return <AssistantSkeleton statusMessage={streamingStatus} />;
  }

  return (
    <div className="group mv-assistant">
      {showAvatar ? (
        <SaarthiMark
          state={stillTyping ? "streaming" : "idle"}
          className="mv-assistant-mark h-8 w-8"
        />
      ) : null}

      <div className="mv-assistant-body">
        {grounding && stillTyping && (
          <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            {t("chat.groundingAuthorities")}
          </p>
        )}
        {visibleContent ? (
          <div {...CLARITY_MASK} className="mv-assistant-surface">
            <div className="mv-stream-md">
              <Markdown
                content={visibleContent}
                onCitationClick={handleCitation}
                webSources={research?.web_sources}
                sources={research?.sources}
                citations={research?.citations}
              />
              {stillTyping && (
                <span
                  className="stream-caret ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[2px] bg-slate-600 dark:bg-slate-300"
                  aria-hidden
                />
              )}
            </div>
          </div>
        ) : null}

        {message.error && !stillTyping && (
          <div
            role="alert"
            className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3 py-2 text-[13px] text-amber-900 dark:border-amber-400/25 dark:bg-amber-900/15 dark:text-amber-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{chatErrorMessage(t, message.error)}</span>
            {message.error === "insufficient_balance" ? (
              <Button asChild size="sm" variant="outline" className="h-7 rounded-lg px-2.5 text-xs">
                <Link href="/wallet">{t("chat.addBalance")}</Link>
              </Button>
            ) : onRetry ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 rounded-lg px-2.5 text-xs"
                onClick={() => onRetry(message.id)}
              >
                <RotateCcw className="mr-1 h-3 w-3" aria-hidden />
                {t("chat.retry")}
              </Button>
            ) : null}
          </div>
        )}

        <div className={showMetadata ? "mv-assistant-after mv-assistant-after--complete" : "mv-assistant-after"}>
          {showMetadata && (
            <AnswerToolbar
              content={message.content}
              title={research?.query}
              question={question || research?.query}
              sources={[
                ...(cited?.kb ?? []).map(({ source: s }) => ({
                  title: s.title ?? undefined,
                  citation: s.citation ?? undefined,
                })),
                ...(cited?.web ?? []).map(({ source: s }) => ({ title: s.title, url: s.url })),
              ]}
              disclaimer={research?.disclaimer}
              messageId={message.id}
              readAloudStatus={readAloudStatus}
              readAloudActiveId={readAloudActiveId}
              onReadAloudToggle={onReadAloudToggle}
              onReadAloudStop={onReadAloudStop}
              hasGrounding={Boolean(research && (research.sources.length > 0 || research.citations.length > 0 || (research.web_sources?.length ?? 0) > 0))}
              groundingOpen={groundingOpen}
              onGroundingToggle={() => setGroundingOpen((o) => !o)}
            />
          )}

          {research && showMetadata && (
            <div className="space-y-3">
              {research.web_images?.length > 0 && (
                <ImageGallery images={toGalleryImages(research.web_images)} />
              )}

              {groundingOpen && (
                <ResearchMetadataPanel
                  research={research}
                  onCitationClick={handleCitation}
                  anchorPrefix={message.id}
                  initialOpen
                />
              )}

              {matches && FEATURES.AI_MATCHING && (
                <AdvocateMatchesPanel initial={matches} caseId={caseId} seed={sessionId} fresh={fresh} />
              )}
              {proposal && FEATURES.BOOKING && (
                <BookingProposalCard
                  proposal={proposal}
                  caseId={caseId}
                  fresh={fresh}
                  onBooked={(status) => onProposalBooked?.(message.id, status)}
                />
              )}
              {appointment && <AppointmentConfirmationCard appointment={appointment} />}
              {(draft || draftLoading) && (
                <DraftDocumentCard draft={draft} loading={draftLoading} fresh={fresh} />
              )}

              {research.disclaimer && (
                <p className="mv-msg-disclaimer">{research.disclaimer}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
