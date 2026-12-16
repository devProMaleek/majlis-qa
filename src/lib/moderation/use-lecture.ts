"use client";

import { useCallback, useEffect, useState } from "react";
import type { ModeratedSession } from "@/lib/auth/access";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { fetchLecture, newerLecture } from "./lecture-status";
import { SAFETY_RELOAD_MS } from "./use-moderation-queue";

/**
 * The lecture a moderator is working on, kept current. Another moderator or
 * the admin may open or close it, and nothing signals that, so it is read
 * again whenever the screen is shown (Next keeps a visited screen and shows
 * it again on return, with its old state), with the question list's
 * 30-second safety reload, and whenever the tab comes back into view or back
 * online.
 */
export function useLecture(initial: ModeratedSession) {
  const [supabase] = useState(createBrowserSupabaseClient);
  const [lecture, setLecture] = useState(initial);

  const update = useCallback(
    (next: ModeratedSession) =>
      setLecture((current) => newerLecture(current, next)),
    [],
  );

  useEffect(() => {
    const refresh = async () => {
      const latest = await fetchLecture(supabase, initial).catch(() => null);
      if (latest) update(latest);
    };
    void refresh();
    const timer = setInterval(() => void refresh(), SAFETY_RELOAD_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onOnline = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [supabase, initial, update]);

  return { lecture, update };
}
