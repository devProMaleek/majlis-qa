"use client";

import { CheckCircle2Icon } from "lucide-react";
import Image from "next/image";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  fetchEventState,
  fetchSharedEventState,
  submitQuestion,
  type EventState,
} from "@/lib/attendee/api";
import {
  type Draft,
  clearDraft,
  getDeviceId,
  isUnconfirmed,
  loadClosedLecture,
  loadDraft,
  saveClosedLecture,
  saveDraft,
  submissionIdFor,
} from "@/lib/attendee/draft-store";
import {
  QUESTION_MAX_LENGTH,
  questionBodyProblem,
  questionLength,
} from "@/lib/questions/rules";
import { createPublicSupabaseClient } from "@/lib/supabase/public";

// Attendees never use Realtime (1,000+ phones would exceed its connection
// limits), so the page asks for the open lecture on this interval while it is
// visible, and again whenever the phone comes back to it or back online.
// While a lecture is open there is less to learn (the database refuses a
// question once it closes), so only every fourth of these checks is made, to
// stay within Vercel's free requests: see docs/kbc/load-test.md before
// changing either number.
const POLL_INTERVAL_MS = 30_000;
const INTERVALS_WHILE_OPEN = 4;

type Lecture = NonNullable<EventState["session"]>;
type LectureState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; open: Lecture | null };
type Notice =
  | { kind: "too_short" | "too_long" | "invalid" }
  | { kind: "rate_limited"; minutes: number };

const validationCopy = {
  too_short: "Questions need at least 10 characters.",
  too_long: `Questions can have up to ${QUESTION_MAX_LENGTH.toLocaleString("en")} characters.`,
} as const;

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function subscribeToConnection(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function rateLimitCopy(minutes: number) {
  return `You've sent several questions in the last few minutes. Please wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} before sending another.`;
}

export function AttendeeQuestionPanel({
  event,
  organisationSlug,
  eventSlug,
}: {
  event: { id: string; name: string };
  organisationSlug: string;
  eventSlug: string;
}) {
  const ids = useId();
  const boxId = `${ids}-question`;
  const countId = `${ids}-count`;
  const errorId = `${ids}-error`;
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const sentRef = useRef<HTMLParagraphElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const clientRef = useRef<ReturnType<typeof createPublicSupabaseClient>>(null);
  const refreshRef = useRef<() => void>(() => {});
  // Counts lecture checks as they start, so a reply can tell which checks
  // began after it.
  const checksRef = useRef(0);
  // closedLecture's session, for checks to read when their answer arrives.
  const closedSessionRef = useRef<string | null>(null);
  const wasSent = useRef(false);

  const online = useSyncExternalStore(
    subscribeToConnection,
    () => navigator.onLine,
    () => true,
  );
  const [lecture, setLecture] = useState<LectureState>({ kind: "loading" });
  // Saved text comes back after a reload, a crash or a dropped connection. The
  // server has no storage and renders null; that can't cause a hydration
  // mismatch because nothing that reads the draft renders before the first
  // lecture check, which only happens in the browser.
  const [draft, setDraft] = useState<Draft | null>(() =>
    loadDraft(browserStorage(), event.id),
  );
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // The lecture the server said had closed when a question was sent to it.
  // It counts as closed until a lecture check started after that reply shows
  // it open again, however many checks fail. It is saved on the device, so a
  // reload still knows; every check after a reload starts after the reply.
  const [closedLecture, setClosedLecture] = useState<{
    sessionId: string;
    afterCheck: number;
  } | null>(() => {
    const sessionId = loadClosedLecture(browserStorage(), event.id);
    return sessionId ? { sessionId, afterCheck: 0 } : null;
  });
  const closedSessionId = closedLecture?.sessionId ?? null;
  useEffect(() => {
    closedSessionRef.current = closedSessionId;
    saveClosedLecture(browserStorage(), event.id, closedSessionId);
  }, [event.id, closedSessionId]);

  function client() {
    clientRef.current ??= createPublicSupabaseClient();
    return clientRef.current;
  }

  useEffect(() => {
    let stopped = false;
    let running = false;
    let again = false;
    let openSessionId: string | null = null;
    let intervals = 0;
    const refresh = async () => {
      intervals = 0;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          const check = ++checksRef.current;
          try {
            let state = await fetchSharedEventState(organisationSlug, eventSlug);
            // The shared answer may have been saved before the database said
            // this lecture had closed, so only the database can reopen it.
            if (state?.session && state.session.id === closedSessionRef.current)
              state = await fetchEventState(
                (clientRef.current ??= createPublicSupabaseClient()),
                organisationSlug,
                eventSlug,
              );
            openSessionId = state?.session?.id ?? null;
            // An event unpublished while the page is open accepts nothing.
            if (!stopped) {
              setLecture({ kind: "ready", open: state?.session ?? null });
              setClosedLecture((closed) =>
                closed &&
                check > closed.afterCheck &&
                state?.session?.id === closed.sessionId
                  ? null
                  : closed,
              );
            }
          } catch {
            // Keep showing the last known lecture; the next check may succeed.
            if (!stopped)
              setLecture((current) =>
                current.kind === "loading" ? { kind: "unavailable" } : current,
              );
          }
        } while (again && !stopped);
      } finally {
        running = false;
      }
    };
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onInterval = () => {
      intervals += 1;
      const waiting =
        openSessionId === null || openSessionId === closedSessionRef.current;
      if (waiting || intervals >= INTERVALS_WHILE_OPEN) refreshIfVisible();
    };
    refreshRef.current = () => void refresh();
    void refresh();
    const timer = window.setInterval(onInterval, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("online", refreshIfVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("online", refreshIfVisible);
    };
  }, [organisationSlug, eventSlug]);

  // Move focus to the confirmation, and back to the box for the next question.
  useEffect(() => {
    if (sent) sentRef.current?.focus();
    else if (wasSent.current) boxRef.current?.focus();
    wasSent.current = sent;
  }, [sent]);

  function keep(next: Draft | null) {
    setDraft(next);
    if (next) saveDraft(browserStorage(), event.id, next);
    else clearDraft(browserStorage(), event.id);
  }

  const open =
    lecture.kind === "ready" && lecture.open?.id !== closedLecture?.sessionId
      ? lecture.open
      : null;
  // The draft stays with the lecture that was open when typing started.
  const draftLectureClosed =
    draft !== null &&
    (draft.sessionId === closedLecture?.sessionId ||
      (lecture.kind === "ready" && open?.id !== draft.sessionId));
  const unconfirmed = isUnconfirmed(draft);
  // A send whose reply never arrived may have been stored before the lecture
  // closed. Only the server can tell, so "Try again" stays available and it
  // answers either "accepted" (it was stored) or "session_closed" (it wasn't).
  const blockedByClosedLecture = draftLectureClosed && !unconfirmed;
  // The lecture open now. A question kept from a closed lecture goes there
  // only when the attendee taps the button that names it (Review Focus 3).
  const nextLecture = blockedByClosedLecture ? open : null;
  // A saved draft stays visible, and can be sent, even when the lecture check
  // fails: it is tied to its lecture and the server decides.
  const showForm =
    (lecture.kind === "ready" && open !== null) ||
    (lecture.kind !== "loading" && draft !== null);
  const body = draft?.body ?? "";
  const length = questionLength(body);
  const validation =
    notice?.kind === "too_short" || notice?.kind === "too_long"
      ? validationCopy[notice.kind]
      : null;

  function changeBody(value: string) {
    setNotice(null);
    if (!value) keep(null);
    else if (draft) keep({ ...draft, body: value });
    else if (open)
      keep({
        body: value,
        sessionId: open.id,
        sessionTitle: open.title,
        submissionId: null,
        attemptedBody: null,
      });
  }

  async function send() {
    if (sending || !online || (blockedByClosedLecture && !nextLecture)) return;
    const problem = questionBodyProblem(body);
    if (!draft || problem) {
      setNotice({ kind: problem ?? "too_short" });
      boxRef.current?.focus();
      return;
    }
    // Moved to the lecture now open as a new question with a new ID.
    const target = nextLecture
      ? {
          ...draft,
          sessionId: nextLecture.id,
          sessionTitle: nextLecture.title,
          submissionId: null,
          attemptedBody: null,
        }
      : draft;
    // Saved before sending, so a retry after a reload reuses the same ID.
    const attempt = submissionIdFor(target, () => crypto.randomUUID());
    keep(attempt);
    setNotice(null);
    setSending(true);
    const outcome = await submitQuestion(client(), {
      sessionId: attempt.sessionId,
      submissionId: attempt.submissionId,
      deviceId: getDeviceId(browserStorage()),
      body: attempt.body,
    });
    setSending(false);
    if (outcome.result === "accepted") {
      keep(null);
      setSent(true);
    } else if (outcome.result === "session_closed") {
      // Definitely not stored, so the attempt is settled: the draft is no
      // longer unconfirmed and keeps no submission ID.
      keep({ ...attempt, submissionId: null, attemptedBody: null });
      // The closed message follows the lecture's state, so it goes once a
      // later check shows the lecture open again.
      closedSessionRef.current = attempt.sessionId;
      setClosedLecture({
        sessionId: attempt.sessionId,
        afterCheck: checksRef.current,
      });
      refreshRef.current();
    } else if (outcome.result === "rate_limited") {
      // Refused, so nothing was stored: the next send gets a new ID.
      keep({ ...attempt, submissionId: null, attemptedBody: null });
      setNotice({
        kind: "rate_limited",
        minutes: Math.max(1, Math.ceil(outcome.retryAfterSeconds / 60)),
      });
    } else if (outcome.result === "invalid") {
      keep({ ...attempt, submissionId: null, attemptedBody: null });
      setNotice({ kind: "invalid" });
    }
    // network_error: the draft keeps its submission ID, which marks it as
    // unconfirmed below, and "Try again" resends it with that same ID.
  }

  function discard() {
    setConfirmingDiscard(false);
    setNotice(null);
    keep(null);
  }

  let status: string | null = null;
  if (!online)
    status = draft
      ? "You're offline. Your question is saved on this device and you can send it when you're back online."
      : "You're offline. You can write your question now and send it when you're back online.";
  else if (draft && !sending && draftLectureClosed)
    status = unconfirmed
      ? `We couldn't confirm that your question reached '${draft.sessionTitle}' before it closed. Tap Try again to check.`
      : `'${draft.sessionTitle}' has closed, so your question wasn't sent. It's saved on this device.${nextLecture ? "" : " You can send it when the next lecture opens."}`;
  else if (notice?.kind === "rate_limited") status = rateLimitCopy(notice.minutes);
  else if (notice?.kind === "invalid")
    status =
      "Your question wasn't sent. Questions need 10 to 1,000 characters.";
  else if (unconfirmed && !sending)
    status =
      "We couldn't confirm that your question was sent. It's saved on this device. Tap Try again to check.";

  return (
    <section
      aria-labelledby={`${ids}-heading`}
      className="flex flex-col gap-6 sm:rounded-2xl sm:border sm:bg-card sm:px-[30px] sm:py-8 lg:gap-5 lg:px-[45px] lg:py-[38px]"
    >
      <div className="flex flex-col gap-[13px] lg:gap-5">
        {lecture.kind === "ready" &&
          (open ? (
            <Badge
              variant="success"
              className="gap-[7px] px-2.5 py-2 text-xs font-semibold"
            >
              <Image
                src="/icons/attendee/status-dot.svg"
                width={7}
                height={7}
                alt=""
                unoptimized
              />
              Accepting questions
            </Badge>
          ) : (
            <Badge
              variant="secondary"
              className="gap-[7px] px-2.5 py-2 text-xs font-semibold"
            >
              <span aria-hidden="true" className="size-[7px] rounded-full bg-muted-foreground" />
              Questions closed
            </Badge>
          ))}
        <h1
          ref={headingRef}
          id={`${ids}-heading`}
          tabIndex={-1}
          className="text-[29px] leading-tight font-bold outline-none sm:text-[34px]"
        >
          Ask the lecturer
        </h1>
        <p className="text-sm leading-normal text-muted-foreground sm:text-base">
          Your question will be shared privately with the event moderators.
        </p>
      </div>

      {lecture.kind === "loading" && (
        <div
          role="status"
          className="rounded-[14px] border bg-card p-[18px] text-sm text-muted-foreground sm:rounded-xl"
        >
          Checking for the current lecture…
        </div>
      )}
      {lecture.kind === "unavailable" && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-[14px] border bg-card p-[18px] sm:rounded-xl"
        >
          <p className="text-sm leading-relaxed">
            We couldn&apos;t check for the current lecture. Check your
            connection; this page keeps trying.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => refreshRef.current()}
          >
            Check again
          </Button>
        </div>
      )}
      {lecture.kind === "ready" &&
        (open ? (
          <div className="flex flex-col gap-2 rounded-[14px] border bg-card p-[18px] sm:gap-[9px] sm:rounded-xl">
            <p className="text-[10px] leading-tight font-semibold text-primary uppercase">
              Now speaking
            </p>
            <h2
              dir="auto"
              className="text-lg leading-snug font-semibold break-words sm:text-base"
            >
              {open.title}
            </h2>
            <p className="text-xs leading-snug text-muted-foreground sm:text-[13px]">
              {open.lecturerName ? (
                <>
                  <span dir="auto">{open.lecturerName}</span> · Questions open
                </>
              ) : (
                "Questions open"
              )}
            </p>
          </div>
        ) : (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-[14px] border bg-card p-[18px] sm:rounded-xl"
          >
            <h2 className="text-lg leading-snug font-semibold sm:text-base">
              Questions are closed right now.
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              You can ask during the next lecture. This page updates by itself.
            </p>
          </div>
        ))}

      {sent ? (
        <div className="flex flex-col items-start gap-4 rounded-[14px] border bg-card p-[18px] sm:rounded-xl">
          <p
            ref={sentRef}
            tabIndex={-1}
            role="status"
            className="flex items-start gap-2 text-base leading-snug font-semibold outline-none"
          >
            <CheckCircle2Icon
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-success-foreground"
            />
            Question sent. Only the moderators will see it.
          </p>
          <Button type="button" onClick={() => setSent(false)}>
            Ask another question
          </Button>
        </div>
      ) : (
        showForm && (
          <form
            noValidate
            aria-busy={sending}
            onSubmit={(formEvent) => {
              formEvent.preventDefault();
              void send();
            }}
            className="flex flex-col gap-[10px] lg:gap-[17px]"
          >
            <div className="flex flex-col gap-2.5">
              <Label
                htmlFor={boxId}
                className="text-[15px] font-semibold sm:text-base"
              >
                Your question
              </Label>
              <Textarea
                ref={boxRef}
                id={boxId}
                name="question"
                dir="auto"
                placeholder="Assalamu alaykum. My question is..."
                value={body}
                readOnly={sending}
                onChange={(changeEvent) => changeBody(changeEvent.target.value)}
                aria-invalid={validation ? true : undefined}
                aria-describedby={validation ? `${countId} ${errorId}` : countId}
                className="min-h-[100px] resize-y px-[15px] py-5 break-words sm:min-h-[132px]"
              />
              <p
                id={countId}
                className={cn(
                  "text-[11px] leading-snug text-muted-foreground sm:text-xs",
                  length > QUESTION_MAX_LENGTH && "font-semibold text-destructive",
                )}
              >
                {length.toLocaleString("en")} / 1,000 characters
              </p>
              {validation && <FieldError id={errorId}>{validation}</FieldError>}
            </div>
            <div className="flex flex-col">
              <Button
                type="submit"
                disabled={
                  sending ||
                  !online ||
                  (blockedByClosedLecture && !nextLecture)
                }
                className="w-full justify-between gap-3.5 rounded-[10px] px-5 py-[15px] text-left"
              >
                <span className="min-w-0 flex-1 break-words whitespace-normal">
                  {sending
                    ? "Sending…"
                    : nextLecture
                      ? `Send to '${nextLecture.title}'`
                      : unconfirmed
                        ? "Try again"
                        : "Send question"}
                </span>
                <Image
                  src="/icons/attendee/arrow.svg"
                  width={18}
                  height={18}
                  alt=""
                  unoptimized
                />
              </Button>
              {blockedByClosedLecture && (
                <Button
                  ref={discardRef}
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmingDiscard(true)}
                  className="mt-3 w-full rounded-[10px] py-[15px]"
                >
                  Discard question
                </Button>
              )}
              {/* Always present, so screen readers announce what appears in it. */}
              <div aria-live="polite">
                {status && (
                  <p className="mt-3 text-sm leading-relaxed font-medium">
                    {status}
                  </p>
                )}
              </div>
            </div>
          </form>
        )
      )}

      {/* Outside the form, which is gone once the question is discarded
          while no lecture is open. */}
      <Dialog open={confirmingDiscard} onOpenChange={setConfirmingDiscard}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={(closeEvent) => {
            closeEvent.preventDefault();
            (discardRef.current ?? boxRef.current ?? headingRef.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Discard this question?</DialogTitle>
            <DialogDescription>
              It will be removed from this device and can&apos;t be recovered.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmingDiscard(false)}
            >
              Keep question
            </Button>
            <Button type="button" variant="destructive" onClick={discard}>
              Discard question
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="flex items-center gap-[7px] text-[11px] leading-snug text-muted-foreground sm:gap-3 sm:text-[13px]">
        <Image
          src="/icons/attendee/shield.svg"
          width={18}
          height={18}
          alt=""
          unoptimized
          className="shrink-0 sm:hidden"
        />
        <Image
          src="/icons/attendee/shield-desktop.svg"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="hidden shrink-0 sm:block"
        />
        Anonymous. Only the moderators see your question. No account needed.
      </p>
    </section>
  );
}
