import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { ModeratorWorkspace } from "@/components/moderator/moderator-workspace";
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
    <>
      <div className="flex flex-col gap-2">
        <p className="body-copy" dir="auto">
          {session.eventName}
        </p>
        <h1 className="page-title break-words" dir="auto">
          {session.title}
        </h1>
        <SessionStatusBadge status={session.status} />
      </div>
      <ModeratorWorkspace sessionId={session.id} />
    </>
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
    <div className="page-width flex flex-col gap-6 pt-7 pb-[30px]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        <Link className="review-link" href="/staff">
          All lectures
        </Link>
      </header>
      <main id="main-content" tabIndex={-1} className="flex flex-col gap-6">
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
