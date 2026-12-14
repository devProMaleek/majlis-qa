import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AttendeeHeader } from "@/components/attendee/attendee-header";
import { AttendeeQuestionPanel } from "@/components/attendee/question-panel";
import { fetchEventState } from "@/lib/attendee/api";
import { createPublicSupabaseClient } from "@/lib/supabase/public";

export const metadata: Metadata = { title: "Ask the lecturer" };

type EventParams = { organisationSlug: string; eventSlug: string };

// The database's own slug rules; anything else cannot name an event, so it is
// refused without a lookup (or a cache entry).
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isSlug = (value: string, maxLength: number) =>
  value.length <= maxLength && slugPattern.test(value);

// Only the event is cached, never its open lecture: the panel asks for that
// itself, so a cached page can't show a lecture that has since closed. A
// thrown lookup is not cached; "not found" is, for at most a few minutes.
async function findPublishedEvent(organisationSlug: string, eventSlug: string) {
  "use cache";
  cacheLife("minutes");
  const state = await fetchEventState(
    createPublicSupabaseClient(),
    organisationSlug,
    eventSlug,
  );
  return state && state.event;
}

async function EventContent({ params }: { params: Promise<EventParams> }) {
  const { organisationSlug, eventSlug } = await params;
  if (!isSlug(organisationSlug, 80) || !isSlug(eventSlug, 100)) notFound();
  const event = await findPublishedEvent(organisationSlug, eventSlug);
  if (!event) notFound();
  return (
    <>
      <AttendeeHeader event={event} />
      <main id="main-content" tabIndex={-1} className="page-width pb-10">
        <div className="w-full max-w-[760px]">
          <AttendeeQuestionPanel
            key={event.id}
            event={{ id: event.id, name: event.name }}
            organisationSlug={organisationSlug}
            eventSlug={eventSlug}
          />
        </div>
      </main>
    </>
  );
}

function EventLoading() {
  return (
    <>
      <AttendeeHeader />
      <main id="main-content" tabIndex={-1} className="page-width pb-10">
        <p role="status" className="body-copy">
          Loading the event…
        </p>
      </main>
    </>
  );
}

// Without sample params the slugs are only known per request, so they are
// read inside Suspense (Cache Components).
export default function EventPage({ params }: { params: Promise<EventParams> }) {
  return (
    <Suspense fallback={<EventLoading />}>
      <EventContent params={params} />
    </Suspense>
  );
}
