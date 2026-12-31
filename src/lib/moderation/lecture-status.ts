import type { ModeratedSession } from "@/lib/auth/access";
import type { createBrowserSupabaseClient } from "@/lib/supabase/browser";

type StaffClient = ReturnType<typeof createBrowserSupabaseClient>;
type LectureRow = {
  id: string;
  title: string;
  lecturer_name: string | null;
  position: number;
  status: ModeratedSession["status"];
  revision: number;
};

// A request lost on a poor connection must not leave the button waiting.
const REQUEST_TIMEOUT_MS = 10_000;

// The event stays as it was: only the lecture is read again.
const toLecture = (
  row: LectureRow,
  { eventId, eventName }: ModeratedSession,
): ModeratedSession => ({
  id: row.id,
  title: row.title,
  lecturerName: row.lecturer_name,
  position: row.position,
  status: row.status,
  revision: row.revision,
  eventId,
  eventName,
});

/** The row to show: an older read never replaces a newer change. */
export function newerLecture(
  current: ModeratedSession,
  next: ModeratedSession,
): ModeratedSession {
  return next.revision >= current.revision ? next : current;
}

/**
 * What a moderator reads when opening or closing questions fails. The
 * database names the open lecture (23505 DETAIL) only to staff who may read
 * it. An empty code means no reply arrived, so the change may have saved.
 */
export function lectureChangeErrorMessage(
  code: string | null,
  details: string | null,
  { refreshed }: { refreshed: boolean },
): string {
  if (code === null)
    return "Couldn't confirm the change. Check the lecture's status before trying again.";
  if (code === "23505")
    return details?.trim()
      ? `'${details}' is still open. Close it first, or ask the admin.`
      : "Another lecture is still open. Close it first, or ask the admin.";
  if (code === "40001")
    return refreshed
      ? "This lecture was changed by someone else. It has been refreshed."
      : "This lecture was changed by someone else. Reload the page to see the latest.";
  if (code === "42501") return "You no longer have access to this lecture.";
  return "Not saved. Try again.";
}

/** Reads the lecture again; null when it could not be read. */
export async function fetchLecture(
  supabase: StaffClient,
  current: ModeratedSession,
): Promise<ModeratedSession | null> {
  const { data, error } = await supabase
    .from("lecture_sessions")
    .select("id, title, lecturer_name, position, status, revision")
    .eq("id", current.id)
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    .maybeSingle();
  return error || !data ? null : toLecture(data, current);
}

/** Opens or closes questions through the checked database function. */
export async function changeLectureStatus(
  supabase: StaffClient,
  current: ModeratedSession,
  desired: "open" | "closed",
): Promise<
  | { ok: true; lecture: ModeratedSession }
  | { ok: false; code: string | null; details: string | null }
> {
  const { data, error } = await supabase
    .rpc("set_session_status", {
      target_session_id: current.id,
      expected_revision: current.revision,
      desired_status: desired,
    })
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
  if (error || !data)
    return { ok: false, code: error?.code || null, details: error?.details || null };
  return { ok: true, lecture: toLecture(data, current) };
}
