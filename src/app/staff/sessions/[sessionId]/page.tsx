import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SessionStatusBadge } from "@/components/moderator/session-status-badge";
import { requireModeratedSession } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Moderate questions" };

type SessionParams = { sessionId: string };

async function ModeratorScreen({
  params,
}: {
  params: Promise<SessionParams>;
}) {
  const { sessionId } = await params;
  const { session } = await requireModeratedSession(sessionId);
  return (
    <div className="flex flex-col gap-2">
      <p className="body-copy" dir="auto">
        {session.eventName}
      </p>
      <h1 className="page-title break-words" dir="auto">
        {session.title}
      </h1>
      <SessionStatusBadge status={session.status} />
    </div>
  );
}

// The lecture ID is only known per request, so it is read inside Suspense
// (Cache Components).
export default function ModeratorPage({
  params,
}: {
  params: Promise<SessionParams>;
}) {
  return (
    <div className="page-width flex max-w-5xl flex-col gap-5 py-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[19px] font-bold">Majlis Q&A</p>
        <Link className="review-link" href="/staff">
          All lectures
        </Link>
      </header>
      <main id="main-content" tabIndex={-1} className="flex flex-col gap-5">
        <Suspense
          fallback={
            <p className="body-copy" role="status">
              Checking your access to this lecture…
            </p>
          }
        >
          <ModeratorScreen params={params} />
        </Suspense>
      </main>
    </div>
  );
}
