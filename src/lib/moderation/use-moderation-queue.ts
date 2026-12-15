"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import {
  ACTION_TARGET,
  mergeQuestions,
  transitionErrorMessage,
  type ModerationQuestion,
  type QuestionAction,
  type QuestionStatus,
} from "./queue";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline";

type QuestionRow = {
  id: string;
  body: string;
  status: QuestionStatus;
  revision: number;
  created_at: string;
  updated_at: string;
};

const toQuestion = (row: QuestionRow): ModerationQuestion => ({
  id: row.id,
  body: row.body,
  status: row.status,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// A burst of signals (several attendees at once) becomes one reload.
const SIGNAL_RELOAD_DELAY_MS = 250;
// Broadcasts only stream once the first private join has finished, so a
// second reload after joining catches anything sent in between.
const SECOND_JOIN_RELOAD_MS = 2_000;
// Catches anything a dropped signal missed, and keeps the list current when
// Realtime cannot connect at all.
const SAFETY_RELOAD_MS = 30_000;
const MAX_RESUBSCRIBE_DELAY_MS = 30_000;
// A request lost on a poor connection must not hold up every later reload.
const REQUEST_TIMEOUT_MS = 10_000;
// Live updates count as paused only after this long without them, so a
// normal join or a quick rejoin shows no note.
const PAUSED_NOTE_DELAY_MS = 5_000;
// The Data API returns at most this many rows (max_rows).
export const QUESTION_LIMIT = 1_000;

function subscribeToNetwork(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * The questions of one lecture, kept current from the database. Realtime only
 * says that something changed (no question text travels over it); every
 * change is read back through the moderator's own session, so RLS decides
 * what arrives. Actions are applied only from the row the database returns.
 */
export function useModerationQueue(sessionId: string) {
  const [supabase] = useState(createBrowserSupabaseClient);
  const [questions, setQuestions] = useState<ModerationQuestion[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [atLimit, setAtLimit] = useState(false);
  const [liveUpdatesPaused, setLiveUpdatesPaused] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [channelState, setChannelState] =
    useState<Exclude<ConnectionState, "offline">>("connecting");
  const online = useSyncExternalStore(
    subscribeToNetwork,
    () => navigator.onLine,
    () => true,
  );

  const inFlight = useRef<Promise<void> | null>(null);
  const reloadAgain = useRef(false);

  const reload = useCallback((): Promise<void> => {
    // One reload at a time; a request made meanwhile runs once more after it.
    if (inFlight.current) {
      reloadAgain.current = true;
      return inFlight.current;
    }
    const run = async () => {
      do {
        reloadAgain.current = false;
        // Newest first, so a lecture past the limit loses its oldest
        // questions from the screen, never its newest.
        const { data, error } = await supabase
          .from("questions")
          .select("id, body, status, revision, created_at, updated_at")
          .eq("session_id", sessionId)
          .order("created_at", { ascending: false })
          .limit(QUESTION_LIMIT)
          .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
        if (error || !data) {
          // Keep what is on screen; the next signal or safety reload retries.
          setReloadFailed(true);
          continue;
        }
        setQuestions((current) => mergeQuestions(current, data.map(toQuestion)));
        setAtLimit(data.length >= QUESTION_LIMIT);
        setLoaded(true);
        setReloadFailed(false);
        setLastSyncedAt(new Date());
      } while (reloadAgain.current);
    };
    inFlight.current = run().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, [supabase, sessionId]);

  useEffect(() => {
    let disposed = false;
    let channel: RealtimeChannel | null = null;
    let wasLive = false;
    let resubscribes = 0;
    let signalTimer: ReturnType<typeof setTimeout> | undefined;
    let joinTimer: ReturnType<typeof setTimeout> | undefined;
    let resubscribeTimer: ReturnType<typeof setTimeout> | undefined;
    let pausedTimer: ReturnType<typeof setTimeout> | undefined;

    const notLive = () => {
      pausedTimer ??= setTimeout(
        () => setLiveUpdatesPaused(true),
        PAUSED_NOTE_DELAY_MS,
      );
    };

    const onSignal = () => {
      if (signalTimer) return;
      signalTimer = setTimeout(() => {
        signalTimer = undefined;
        void reload();
      }, SIGNAL_RELOAD_DELAY_MS);
    };

    // The list comes from the database whether or not Realtime connects.
    void reload();
    notLive();

    const subscribe = async () => {
      // The join carries whatever token the socket holds, so make sure it
      // holds the current session's before joining a private topic.
      await supabase.realtime.setAuth();
      if (disposed) return;
      const joining = supabase.channel(`questions:${sessionId}`, {
        config: { private: true },
      });
      channel = joining;
      joining
        .on("broadcast", { event: "changed" }, onSignal)
        .subscribe((status) => {
          if (disposed || channel !== joining) return;
          if (status === "SUBSCRIBED") {
            wasLive = true;
            resubscribes = 0;
            clearTimeout(pausedTimer);
            pausedTimer = undefined;
            setLiveUpdatesPaused(false);
            setChannelState("live");
            void reload();
            clearTimeout(joinTimer);
            joinTimer = setTimeout(() => void reload(), SECOND_JOIN_RELOAD_MS);
            return;
          }
          setChannelState(wasLive ? "reconnecting" : "connecting");
          notLive();
          if (status === "CLOSED") {
            // A closed channel leaves the socket for good: join a new one.
            channel = null;
            const delay = Math.min(
              MAX_RESUBSCRIBE_DELAY_MS,
              1_000 * 2 ** resubscribes++,
            );
            resubscribeTimer = setTimeout(() => void subscribe(), delay);
          } else {
            // CHANNEL_ERROR or TIMED_OUT: realtime-js rejoins by itself.
            // Reading the session refreshes an expired token, which the
            // client then passes to Realtime for that rejoin.
            void supabase.auth.getSession();
          }
        });
    };
    void subscribe();

    const safetyReload = setInterval(() => void reload(), SAFETY_RELOAD_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const onOnline = () => void reload();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);

    return () => {
      disposed = true;
      clearTimeout(signalTimer);
      clearTimeout(joinTimer);
      clearTimeout(resubscribeTimer);
      clearTimeout(pausedTimer);
      clearInterval(safetyReload);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      const leaving = channel;
      channel = null;
      if (leaving)
        void supabase.removeChannel(leaving).then((result) => {
          if (result !== "ok") leaving.teardown();
        });
    };
  }, [supabase, sessionId, reload]);

  /** Returns null when saved, or the message to show when not. */
  const transition = useCallback(
    async (
      question: ModerationQuestion,
      action: QuestionAction,
    ): Promise<string | null> => {
      const { data, error } = await supabase
        .rpc("transition_question", {
          target_question_id: question.id,
          expected_revision: question.revision,
          desired_status: ACTION_TARGET[action],
        })
        .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
      if (error || !data) {
        await reload();
        return transitionErrorMessage(error?.code);
      }
      setQuestions((current) =>
        mergeQuestions(current, [toQuestion(data)], { partial: true }),
      );
      return null;
    },
    [supabase, reload],
  );

  const connection: ConnectionState = online ? channelState : "offline";
  return {
    questions,
    loaded,
    reloadFailed,
    atLimit,
    // Realtime has not been live for a while; the 30-second reload still runs.
    liveUpdatesPaused: online && liveUpdatesPaused,
    connection,
    lastSyncedAt,
    reload,
    transition,
  };
}
