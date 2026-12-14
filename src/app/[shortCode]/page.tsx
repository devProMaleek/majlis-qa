import { cacheLife } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AttendeeHeader } from "@/components/attendee/attendee-header";
import { resolveShortCode } from "@/lib/attendee/api";
import { createPublicSupabaseClient } from "@/lib/supabase/public";

// The database's rules for events.short_code. Codes are matched without
// regard to case, so "/PRACTICE" works like "/practice".
const shortCodePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function findShortCodeTarget(code: string) {
  "use cache";
  cacheLife("minutes");
  return resolveShortCode(createPublicSupabaseClient(), code);
}

async function ShortCodeRedirect({
  params,
}: {
  params: Promise<{ shortCode: string }>;
}) {
  const code = (await params).shortCode.toLowerCase();
  if (code.length > 40 || !shortCodePattern.test(code)) notFound();
  const target = await findShortCodeTarget(code);
  if (!target) notFound();
  return redirect(
    `/e/${encodeURIComponent(target.organisationSlug)}/${encodeURIComponent(target.eventSlug)}`,
  );
}

// A short address that is easy to type from a poster (for example /practice).
// The code is only known per request, so it is read inside Suspense; the
// redirect therefore happens in the browser once the lookup finishes.
export default function ShortCodePage({
  params,
}: {
  params: Promise<{ shortCode: string }>;
}) {
  return (
    <Suspense
      fallback={
        <>
          <AttendeeHeader />
          <main id="main-content" tabIndex={-1} className="page-width pb-10">
            <p role="status" className="body-copy">
              Opening your event…
            </p>
          </main>
        </>
      }
    >
      <ShortCodeRedirect params={params} />
    </Suspense>
  );
}
