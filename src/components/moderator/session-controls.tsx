"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { ModeratedSession } from "@/lib/auth/access";
import {
  changeLectureStatus,
  fetchLecture,
  lectureChangeErrorMessage,
} from "@/lib/moderation/lecture-status";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { SessionStatusBadge } from "./session-status-badge";

/**
 * Opens and closes question time for one lecture (FR-SES-005/006). The
 * database decides: only one lecture per event can be open, and a change made
 * from an out-of-date screen is refused and the lecture read again.
 */
export function SessionControls({
  session,
  onChange,
  disabled = false,
}: {
  session: ModeratedSession;
  onChange: (session: ModeratedSession) => void;
  disabled?: boolean;
}) {
  const [supabase] = useState(createBrowserSupabaseClient);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Set when the moderator's own change succeeds, so focus moves to the
  // button that replaces the one they pressed.
  const changed = useRef(false);
  // Set while a change is waiting for the database.
  const busy = useRef(false);
  const open = session.status === "open";

  useEffect(() => {
    if (changed.current) buttonRef.current?.focus();
    changed.current = false;
  }, [open]);

  async function change(desired: "open" | "closed") {
    // A double tap on the confirmation would send the same revision twice,
    // and the second would be refused as someone else's change.
    if (busy.current) return;
    busy.current = true;
    setConfirming(false);
    setNotice(null);
    setPending(true);
    try {
      const result = await changeLectureStatus(supabase, session, desired);
      if (result.ok) {
        changed.current = result.lecture.status !== session.status;
        onChange(result.lecture);
        return;
      }
      const latest = await fetchLecture(supabase, session);
      if (latest) onChange(latest);
      setNotice(
        lectureChangeErrorMessage(result.code, result.details, {
          refreshed: latest !== null,
        }),
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SessionStatusBadge status={session.status} />
        {open ? (
          <Dialog open={confirming} onOpenChange={setConfirming}>
            <DialogTrigger asChild>
              <Button
                ref={buttonRef}
                type="button"
                variant="outline"
                disabled={disabled || pending}
              >
                Close questions
              </Button>
            </DialogTrigger>
            <DialogContent showCloseButton={false}>
              <DialogHeader>
                <DialogTitle className="break-words">
                  Close questions for &apos;{session.title}&apos;?
                </DialogTitle>
                <DialogDescription>
                  Attendees won&apos;t be able to send new questions. Questions
                  already sent stay here.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirming(false)}
                >
                  Keep open
                </Button>
                <Button type="button" onClick={() => void change("closed")}>
                  Close questions
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : (
          <Button
            ref={buttonRef}
            type="button"
            disabled={disabled || pending}
            onClick={() => void change("open")}
          >
            Open questions
          </Button>
        )}
      </div>
      {notice && (
        <p
          role="alert"
          className="rounded-xl border bg-card p-[18px] text-sm break-words text-destructive"
        >
          {notice}
        </p>
      )}
    </div>
  );
}
