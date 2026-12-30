import "server-only";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { notFound, redirect } from "next/navigation";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function requireIdentity() {
  if (!getSupabaseConfig()) redirect("/auth/sign-in");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (isAuthRetryableFetchError(error))
    throw new Error("Staff access is temporarily unavailable. Please try again.");
  if (error || !data.user) redirect("/auth/sign-in");
  return { supabase, user: data.user };
}

type StaffClient = Awaited<ReturnType<typeof requireIdentity>>["supabase"];
type SessionStatus = Database["public"]["Enums"]["session_status"];

export type ModeratedSession = {
  id: string;
  title: string;
  lecturerName: string | null;
  position: number;
  status: SessionStatus;
  revision: number;
  eventId: string;
  eventName: string;
};

type SessionRow = {
  id: string;
  title: string;
  lecturer_name: string | null;
  position: number;
  status: SessionStatus;
  revision: number;
  events: { id: string; name: string };
};

const toModeratedSession = (row: SessionRow): ModeratedSession => ({
  id: row.id,
  title: row.title,
  lecturerName: row.lecturer_name,
  position: row.position,
  status: row.status,
  revision: row.revision,
  eventId: row.events.id,
  eventName: row.events.name,
});

const unavailable = () =>
  new Error("Staff access could not be loaded. Please try again.");

async function loadMemberships(supabase: StaffClient, userId: string) {
  const { data, error } = await supabase
    .from("organisation_memberships")
    .select("organisation_id,role,organisations!inner(name,slug)")
    .eq("user_id", userId);
  if (error) throw unavailable();
  return data;
}

// Assigned lectures plus every lecture in organisations the user administers.
// RLS also lets anyone read a published event's open lecture, so the lecture
// table is never read unfiltered here.
async function moderatedSessionsFor(
  supabase: StaffClient,
  userId: string,
  memberships: Awaited<ReturnType<typeof loadMemberships>>,
): Promise<ModeratedSession[]> {
  const adminOrganisations = memberships
    .filter((membership) => membership.role === "organisation_admin")
    .map((membership) => membership.organisation_id);
  const [assigned, administered] = await Promise.all([
    supabase
      .from("moderator_assignments")
      .select(
        "lecture_sessions!inner(id,title,lecturer_name,position,status,revision,events!inner(id,name))",
      )
      .eq("user_id", userId),
    adminOrganisations.length
      ? supabase
          .from("lecture_sessions")
          .select(
            "id,title,lecturer_name,position,status,revision,events!inner(id,name)",
          )
          .in("organisation_id", adminOrganisations)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (assigned.error || administered.error) throw unavailable();
  const sessions = new Map<string, ModeratedSession>();
  for (const row of [
    ...assigned.data.map((assignment) => assignment.lecture_sessions),
    ...administered.data,
  ])
    sessions.set(row.id, toModeratedSession(row));
  return [...sessions.values()].sort(
    (a, b) =>
      a.eventName.localeCompare(b.eventName, "en") ||
      a.position - b.position ||
      a.title.localeCompare(b.title, "en"),
  );
}

export async function loadStaffWorkspace() {
  const { supabase, user } = await requireIdentity();
  const memberships = await loadMemberships(supabase, user.id);
  const lectures = memberships.length
    ? await moderatedSessionsFor(supabase, user.id, memberships)
    : [];
  return { email: user.email, memberships, lectures };
}

/** The events behind a list of lectures, in the order the lectures come. */
export function eventsOf(lectures: ModeratedSession[]) {
  const events = new Map<
    string,
    { id: string; name: string; lectures: number }
  >();
  for (const { eventId, eventName } of lectures) {
    const event = events.get(eventId);
    if (event) event.lectures += 1;
    else events.set(eventId, { id: eventId, name: eventName, lectures: 1 });
  }
  return [...events.values()];
}

export async function loadModeratedSessions(): Promise<ModeratedSession[]> {
  const { supabase, user } = await requireIdentity();
  const memberships = await loadMemberships(supabase, user.id);
  return moderatedSessionsFor(supabase, user.id, memberships);
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string) => uuidPattern.test(value);

/**
 * The moderator route's gate. A malformed ID, or a lecture the user may not
 * moderate, is "not found" before anything about the lecture is read; a
 * publicly open lecture is not enough.
 */
export async function requireModeratedSession(sessionId: string) {
  if (!isUuid(sessionId)) notFound();
  const { supabase, user } = await requireIdentity();
  const allowed = await supabase.rpc("can_moderate_session", {
    target_session_id: sessionId,
  });
  if (allowed.error) throw unavailable();
  if (allowed.data !== true) notFound();
  const { data, error } = await supabase
    .from("lecture_sessions")
    .select("id,title,lecturer_name,position,status,revision,events!inner(id,name)")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) throw unavailable();
  if (!data) notFound();
  return { supabase, user, session: toModeratedSession(data) };
}
