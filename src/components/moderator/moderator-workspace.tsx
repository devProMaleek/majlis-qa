"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ModeratedSession } from "@/lib/auth/access";
import {
  countByStatus,
  questionNumbers,
  QUESTION_STATUSES,
  receivedLabel,
  STATUS_LABEL,
  visibleQuestions,
  type ModerationQuestion,
  type QuestionAction,
  type QuestionStatus,
} from "@/lib/moderation/queue";
import {
  QUESTION_LIMIT,
  useModerationQueue,
  type ConnectionState,
} from "@/lib/moderation/use-moderation-queue";
import { useLecture } from "@/lib/moderation/use-lecture";
import { cn } from "@/lib/utils";
import {
  LiveQuestionCard,
  QuestionDetail,
  type QuestionMeta,
} from "./live-question";
import { ReadingView } from "./reading-view";
import { SessionControls } from "./session-controls";

type Filter = QuestionStatus | "all";
const FILTERS: Filter[] = ["all", ...QUESTION_STATUSES];
const FILTER_LABEL: Record<Filter, string> = { all: "All", ...STATUS_LABEL };

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  live: "Live",
  connecting: "Connecting…",
  reconnecting: "Reconnecting…",
  offline: "Offline",
};

const syncedTime = (date: Date) =>
  date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

function ConnectionStatus({ connection }: { connection: ConnectionState }) {
  return (
    <p
      role="status"
      className="inline-flex w-fit shrink-0 items-center gap-[7px] rounded-full bg-muted px-2.5 py-2 text-xs font-semibold"
    >
      {connection === "live" ? (
        <Image
          src="/icons/attendee/status-dot.svg"
          width={7}
          height={7}
          alt=""
          unoptimized
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "size-[7px] rounded-full",
            connection === "offline" ? "bg-destructive" : "bg-warning",
          )}
        />
      )}
      <span
        data-testid="connection-status"
        className={cn(
          connection === "live" && "text-success-foreground",
          connection === "offline" && "text-destructive",
          (connection === "connecting" || connection === "reconnecting") &&
            "text-warning-foreground",
        )}
      >
        {CONNECTION_LABEL[connection]}
      </span>
    </p>
  );
}

// The three totals from FINAL 12:136 (laptop wording) and 12:194 (phone).
function Totals({ counts }: { counts: Record<QuestionStatus, number> }) {
  const totals = [
    { count: counts.new, label: "New", wide: " questions", note: "Awaiting review" },
    { count: counts.selected, label: "Selected", wide: "", note: "Ready to read aloud" },
    { count: counts.answered, label: "Answered", wide: "", note: "Completed this session" },
  ];
  return (
    <ul aria-label="Totals" className="grid grid-cols-3 gap-2 sm:gap-[18px] lg:max-w-[1086px]">
      {totals.map((total) => (
        <li
          key={total.label}
          className="flex min-w-0 flex-col gap-[9px] rounded-xl border bg-card p-2.5 break-words sm:p-[18px]"
        >
          <p className="text-[13px] font-semibold sm:text-base">
            {total.count} {total.label}
            <span className="hidden sm:inline">{total.wide}</span>
          </p>
          <p className="hidden text-[13px] text-muted-foreground sm:block">
            {total.note}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function ModeratorWorkspace({
  session,
}: {
  session: ModeratedSession;
}) {
  const { lecture, update: updateLecture } = useLecture(session);
  const {
    questions,
    loaded,
    reloadFailed,
    atLimit,
    liveUpdatesPaused,
    connection,
    lastSyncedAt,
    transition,
  } = useModerationQueue(session.id);
  const [filter, setFilter] = useState<Filter>("new");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  // Questions with an action waiting for the database, so one cannot be
  // sent twice while actions on other questions stay available.
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const counts = countByStatus(questions);
  const numbers = questionNumbers(questions);
  const visible = visibleQuestions(questions, filter, search);
  // Relative times are measured from the last sync, which happens at least
  // every 30 seconds.
  const now = lastSyncedAt?.getTime() ?? 0;
  const metaFor = (question: ModerationQuestion): QuestionMeta => ({
    number: numbers.get(question.id) ?? 0,
    received: receivedLabel(question.createdAt, now),
  });
  const openQuestion = questions.find((question) => question.id === openId);
  // Every action carries the revision the moderator saw, so acting on a list
  // refreshed by polling is safe; only a device with no network waits
  // (ARCHIVE 5:54).
  const offline = connection === "offline";
  const canAct = !offline && loaded;

  // Every action, from the list or reading mode, marks its question pending
  // until the reply arrives, so neither can act on it again meanwhile.
  // Returns null when saved, or the message to show when not.
  async function run(
    question: ModerationQuestion,
    action: QuestionAction,
  ): Promise<string | null> {
    setPendingIds((ids) => new Set(ids).add(question.id));
    try {
      return await transition(question, action);
    } finally {
      setPendingIds((ids) => {
        const next = new Set(ids);
        next.delete(question.id);
        return next;
      });
    }
  }

  async function act(question: ModerationQuestion, action: QuestionAction) {
    setNotice(null);
    setNotice(await run(question, action));
  }

  let emptyMessage: string | null = null;
  if (loaded && !visible.length)
    emptyMessage = !questions.length
      ? "No questions yet. New questions appear here automatically."
      : search.trim()
        ? "No questions match your search."
        : `No ${FILTER_LABEL[filter].toLowerCase()} questions.`;

  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="body-copy" dir="auto">
          {lecture.eventName}
        </p>
        <h1 className="page-title break-words" dir="auto">
          {lecture.title}
        </h1>
        <SessionControls
          session={lecture}
          onChange={updateLecture}
          disabled={offline}
        />
      </div>
      <section aria-labelledby="live-heading" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-x-[50px] gap-y-3">
          <div className="flex flex-col gap-[5px]">
            <h2 id="live-heading" className="text-[25px] leading-tight font-bold sm:text-[31px]">
              Live questions
            </h2>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Review, select and present questions to the lecturer.
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <ConnectionStatus connection={connection} />
            {lastSyncedAt && (
              <p data-testid="last-synced" className="text-xs text-muted-foreground">
                Last updated {syncedTime(lastSyncedAt)}
              </p>
            )}
          </div>
        </div>

        {offline && (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border bg-card p-[18px] sm:max-w-[430px]">
            <p className="text-base font-semibold">Connection interrupted</p>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              You can still read the questions already loaded. Actions come back
              once the screen reconnects and refreshes the list.
            </p>
          </div>
        )}
        {liveUpdatesPaused && (
          <p role="status" className="body-copy">
            Live updates are paused. The list refreshes every 30 seconds.
          </p>
        )}
        {!offline && reloadFailed && (
          <p role="status" className="body-copy">
            Couldn&apos;t refresh the list. Trying again automatically.
          </p>
        )}
        {notice && (
          <p role="alert" className="rounded-xl border bg-card p-[18px] text-sm text-destructive">
            {notice}
          </p>
        )}

        {atLimit && (
          <p role="status" className="body-copy">
            Showing the newest {QUESTION_LIMIT.toLocaleString("en-GB")} questions.
          </p>
        )}

        <Totals counts={counts} />

        {/* FINAL 12:136 puts this card in the detail panel, which phones
            don't have, so it sits here on every width. */}
        <div className="flex flex-col items-start gap-[9px] rounded-xl border bg-card p-[18px] lg:max-w-[650px]">
          <h3 className="text-base font-semibold">Reading mode</h3>
          <p className="text-[13px] text-muted-foreground">
            Open a distraction-free view with large text for reading aloud.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-1"
            onClick={() => setReading(true)}
          >
            Open reading mode
          </Button>
        </div>
        {reading && (
          <ReadingView
            questions={visibleQuestions(questions, "selected", "")}
            pendingIds={pendingIds}
            disabled={!canAct}
            onAnswer={async (question) => {
              const message = await run(question, "answer");
              return message === null ? { ok: true } : { ok: false, message };
            }}
            onClose={() => setReading(false)}
          />
        )}

        <Tabs
          value={filter}
          onValueChange={(value) => setFilter(value as Filter)}
          className="gap-4"
        >
          <div className="flex flex-col gap-3">
            <label className="relative flex items-center lg:max-w-[430px]">
              <span className="sr-only">Search questions</span>
              <Image
                src="/icons/moderator/search.svg"
                width={20}
                height={20}
                alt=""
                unoptimized
                className="pointer-events-none absolute left-[15px]"
              />
              <Input
                type="search"
                placeholder="Search questions"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-auto rounded-[9px] border-0 bg-card py-[15px] pl-12 text-[13px]"
              />
            </label>
            <TabsList
              variant="line"
              aria-label="Question status"
              className="h-auto w-full flex-wrap justify-start gap-x-1"
            >
              {FILTERS.map((item) => (
                <TabsTrigger key={item} value={item} className="flex-none px-2.5">
                  {FILTER_LABEL[item]}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {item === "all" ? questions.length : counts[item]}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {FILTERS.map((item) => (
            <TabsContent key={item} value={item}>
              <div className="grid gap-7 lg:grid-cols-[390px_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-3.5">
                  <h3 className="flex items-center gap-2.5 text-[19px] font-semibold">
                    <Image
                      src="/icons/moderator/inbox-desktop.svg"
                      width={20}
                      height={20}
                      alt=""
                      unoptimized
                    />
                    {item === "all" ? "All questions" : `${FILTER_LABEL[item]} questions`}
                  </h3>
                  {!loaded && (
                    <p role="status" className="body-copy">
                      Loading questions…
                    </p>
                  )}
                  {emptyMessage && (
                    <p className="rounded-xl border bg-card p-[18px] text-[13px] text-muted-foreground">
                      {emptyMessage}
                    </p>
                  )}
                  <ul aria-label="Questions" className="flex flex-col gap-3.5">
                    {visible.map((question) => (
                      <LiveQuestionCard
                        key={question.id}
                        question={question}
                        meta={metaFor(question)}
                        open={question.id === openId}
                        actionsDisabled={!canAct || pendingIds.has(question.id)}
                        onOpen={() => setOpenId(question.id)}
                        onAction={(action) => void act(question, action)}
                      />
                    ))}
                  </ul>
                </div>
                <QuestionDetail
                  question={openQuestion}
                  meta={openQuestion && metaFor(openQuestion)}
                  actionsDisabled={
                    !canAct ||
                    (openQuestion !== undefined && pendingIds.has(openQuestion.id))
                  }
                  onAction={(action) => openQuestion && void act(openQuestion, action)}
                />
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </section>
    </>
  );
}
