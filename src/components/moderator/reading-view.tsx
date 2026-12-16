"use client";

import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  questionExcerpt,
  type ModerationQuestion,
} from "@/lib/moderation/queue";

export type AnswerResult = { ok: true } | { ok: false; message: string };

// Unavailable buttons stay focusable (aria-disabled, not disabled): a focused
// button that becomes disabled drops focus out of the dialog, and the arrow
// keys stop working.
const unavailable = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

// Keeps the screen on while a moderator reads aloud, where the browser
// allows it. Browsers drop the lock when the page is hidden, so it is asked
// for again when the page comes back, and it is given back on close.
function useScreenWakeLock() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    // Set while a request waits, so the page coming back into view doesn't
    // ask again and leave the first lock held when both are granted.
    let requesting = false;
    let stopped = false;
    const acquire = async () => {
      if (
        requesting ||
        document.visibilityState !== "visible" ||
        (lock && !lock.released)
      )
        return;
      requesting = true;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) void next.release().catch(() => {});
        else lock = next;
      } catch {
        // Refused (low battery, no permission): the screen may dim.
      } finally {
        requesting = false;
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release().catch(() => {});
    };
  }, []);
}

/**
 * Selected questions, one at a time in large type, for reading aloud
 * (FR-MOD-011, ARCHIVE 5:34). Nothing advances by itself. The question on
 * screen stays put while others come and go; when it leaves the list
 * (answered here or by another moderator), the one that took its place shows.
 */
export function ReadingView({
  questions,
  pendingIds,
  onAnswer,
  onClose,
  disabled = false,
}: {
  questions: ModerationQuestion[];
  /** Questions with an action waiting for its reply, here or in the list. */
  pendingIds: ReadonlySet<string>;
  onAnswer: (question: ModerationQuestion) => Promise<AnswerResult>;
  onClose: () => void;
  disabled?: boolean;
}) {
  // Only ever rendered after a click, so the opener is the focused element.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const [shown, setShown] = useState(() => ({
    id: questions[0]?.id ?? null,
    index: 0,
  }));
  // A failed "Mark answered": the question it was for, named by its
  // opening words, and what went wrong.
  const [notice, setNotice] = useState<{
    id: string;
    excerpt: string;
    message: string;
  } | null>(null);
  useScreenWakeLock();

  const found = questions.findIndex((question) => question.id === shown.id);
  const index =
    found >= 0 ? found : Math.max(0, Math.min(shown.index, questions.length - 1));
  const current: ModerationQuestion | undefined = questions[index];
  // One answer at a time: while any action waits for its reply, here or
  // from the list, "Mark answered" waits too, so a late failure can only be
  // about one question.
  const pending = pendingIds.size > 0;
  // That reply can arrive after the moderator has moved on, or after its
  // question has left the list, so the notice then names the question.
  const noticeElsewhere = notice !== null && notice.id !== current?.id;

  // Remember where the question on screen is now, so that if it leaves the
  // list the one that takes its place is shown, not one further on. Set
  // while rendering, as React suggests for state that follows other values.
  if (current && (current.id !== shown.id || index !== shown.index))
    setShown({ id: current.id, index });

  function go(to: number) {
    const question = questions[to];
    if (!question) return;
    setNotice(null);
    setShown({ id: question.id, index: to });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (event.key === "ArrowLeft") go(index - 1);
    else if (event.key === "ArrowRight") go(index + 1);
    else return;
    event.preventDefault();
  }

  async function answer() {
    if (!current || pending || disabled) return;
    const question = current;
    setNotice(null);
    const result = await onAnswer(question);
    if (!result.ok)
      setNotice({
        id: question.id,
        excerpt: questionExcerpt(question.body),
        message: result.message,
      });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-modal="true"
        aria-describedby={undefined}
        showCloseButton={false}
        onKeyDown={onKeyDown}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener?.focus();
        }}
        className="top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 text-base text-foreground ring-0 sm:max-w-none"
      >
        <div className="flex items-center justify-between gap-3 border-b bg-card px-5 py-3.5 sm:px-8">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <DialogTitle className="text-base font-semibold">
              Reading mode
            </DialogTitle>
            {current && (
              <p className="text-sm text-muted-foreground tabular-nums">
                {index + 1} of {questions.length}
              </p>
            )}
          </div>
          <Button type="button" variant="outline" onClick={onClose}>
            <XIcon aria-hidden />
            Close<span className="sr-only"> reading view</span>
          </Button>
        </div>

        {/* Keyed so each question starts at the top, not where the last
            one was scrolled to. */}
        <div
          key={current?.id}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8 lg:px-12 lg:py-10"
        >
          {current ? (
            <p
              dir="auto"
              className="text-[28px] leading-snug font-semibold whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-[34px] lg:text-[40px]"
            >
              {current.body}
            </p>
          ) : (
            <p className="text-lg leading-relaxed text-muted-foreground">
              No selected questions. Select questions from the list to read
              them here.
            </p>
          )}
        </div>

        {/* The notice shows even when no question is left: answering the
            last one can fail after the list has dropped it. */}
        {(current || notice) && (
          <div className="flex flex-col gap-3 border-t bg-card px-5 py-4 sm:px-8">
            {notice && (
              <p role="alert" className="text-sm break-words text-destructive">
                {noticeElsewhere && (
                  <>
                    About &apos;<bdi>{notice.excerpt}</bdi>&apos;:{" "}
                  </>
                )}
                {notice.message}
              </p>
            )}
            {current && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    aria-disabled={index === 0 || undefined}
                    className={unavailable}
                    onClick={() => go(index - 1)}
                  >
                    <ChevronLeftIcon aria-hidden />
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    aria-disabled={index >= questions.length - 1 || undefined}
                    className={unavailable}
                    onClick={() => go(index + 1)}
                  >
                    Next
                    <ChevronRightIcon aria-hidden />
                  </Button>
                </div>
                <Button
                  type="button"
                  size="lg"
                  aria-disabled={disabled || pending || undefined}
                  className={unavailable}
                  onClick={() => void answer()}
                >
                  Mark answered
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
