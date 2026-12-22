import { fetchEventState, isEventAddress, type EventState } from "@/lib/attendee/api";
import { createPublicSupabaseClient } from "@/lib/supabase/public";

// The lecture check every attendee's phone makes. Vercel keeps each answer, so
// a full hall asking at once reaches the database about once every 10 seconds
// (for each Vercel region asked) instead of once per phone. It holds only what
// the event page shows anyone.
//
// An answer is kept for 10 seconds, may be served for 20 more while a new one
// is fetched, and stands in for up to 5 minutes if the database stops
// answering. A closed lecture never accepts a question meanwhile: the database
// decides that when the question arrives.
const SHARED = {
  // The phones themselves always ask again.
  "Cache-Control": "public, max-age=0, must-revalidate",
  "Vercel-CDN-Cache-Control":
    "public, s-maxage=10, stale-while-revalidate=20, stale-if-error=300",
};

// Shorter than a phone's own 20 seconds, so the phone hears about a failure.
const LOOKUP_TIMEOUT_MS = 10_000;

// Vercel doesn't merge requests that arrive before it has an answer to keep,
// so those reaching the same server share one look-up.
const underway = new Map<string, Promise<EventState | null>>();

function lookUp(organisationSlug: string, eventSlug: string) {
  const address = `${organisationSlug}/${eventSlug}`;
  let lookup = underway.get(address);
  if (!lookup) {
    lookup = fetchEventState(createPublicSupabaseClient(), organisationSlug, eventSlug, {
      timeoutMs: LOOKUP_TIMEOUT_MS,
    }).finally(() => underway.delete(address));
    underway.set(address, lookup);
  }
  return lookup;
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/lecture/[organisationSlug]/[eventSlug]">,
) {
  const { organisationSlug, eventSlug } = await params;
  if (!isEventAddress(organisationSlug, eventSlug))
    return new Response(null, { status: 404 });
  try {
    return Response.json(await lookUp(organisationSlug, eventSlug), { headers: SHARED });
  } catch {
    // Vercel serves the last good answer in place of a 500, if it has one.
    return new Response(null, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
