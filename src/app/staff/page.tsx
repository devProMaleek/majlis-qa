import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import {
  eventsOf,
  loadStaffWorkspace,
  type ModeratedSession,
} from "@/lib/auth/access";
import { SignOutForm } from "@/components/auth/sign-out-form";
import { SessionStatusBadge } from "@/components/moderator/session-status-badge";
import { DownloadQuestionsButton } from "@/components/staff/download-questions-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";

export const metadata: Metadata = { title: "Staff workspace" };

function LectureCard({ lecture }: { lecture: ModeratedSession }) {
  const titleId = `lecture-${lecture.id}`;
  return (
    <Card>
      <CardHeader className="gap-3">
        <CardTitle>
          <h3 id={titleId} dir="auto">
            {lecture.title}
          </h3>
        </CardTitle>
        <CardDescription>
          <span dir="auto">{lecture.eventName}</span>
          {lecture.lecturerName ? (
            <>
              {" · "}
              <span dir="auto">{lecture.lecturerName}</span>
            </>
          ) : null}
        </CardDescription>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SessionStatusBadge status={lecture.status} />
          <Button asChild size="sm">
            <Link
              href={`/staff/sessions/${lecture.id}`}
              aria-describedby={titleId}
            >
              Moderate
            </Link>
          </Button>
        </div>
      </CardHeader>
    </Card>
  );
}

function EventDownloadCard({
  event,
}: {
  event: ReturnType<typeof eventsOf>[number];
}) {
  const nameId = `download-${event.id}`;
  return (
    <Card>
      <CardHeader className="gap-3">
        <CardTitle>
          <h3 id={nameId} dir="auto">
            {event.name}
          </h3>
        </CardTitle>
        <CardDescription>
          {event.lectures === 1 ? "1 lecture" : `${event.lectures} lectures`}
        </CardDescription>
        <DownloadQuestionsButton eventId={event.id} describedBy={nameId} />
      </CardHeader>
    </Card>
  );
}

async function StaffWorkspace() {
  const workspace = await loadStaffWorkspace();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Signed in</p>
          <p className="body-copy wrap-anywhere">{workspace.email}</p>
        </div>
        <SignOutForm />
      </div>
      {!workspace.memberships.length ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyTitle>No organisation access</EmptyTitle>
            <EmptyDescription>
              Your account has no current organisation membership. Contact your
              organisation administrator.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <section
            aria-labelledby="lectures-heading"
            className="flex flex-col gap-3"
          >
            <h2 id="lectures-heading" className="section-title">
              Your lectures
            </h2>
            {workspace.lectures.length ? (
              <ul className="flex flex-col gap-3">
                {workspace.lectures.map((lecture) => (
                  <li key={lecture.id}>
                    <LectureCard lecture={lecture} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="body-copy">You have no lectures to moderate yet.</p>
            )}
          </section>
          {workspace.lectures.length ? (
            <section
              aria-labelledby="downloads-heading"
              className="flex flex-col gap-3"
            >
              <h2 id="downloads-heading" className="section-title">
                Download questions
              </h2>
              <p className="body-copy">
                One Excel file for each event, with the questions from the
                lectures above. Keep it within the event team, and delete it
                when you no longer need it.
              </p>
              <ul className="flex flex-col gap-3">
                {eventsOf(workspace.lectures).map((event) => (
                  <li key={event.id}>
                    <EventDownloadCard event={event} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section
            aria-labelledby="organisations-heading"
            className="flex flex-col gap-3"
          >
            <h2 id="organisations-heading" className="section-title">
              Your organisations
            </h2>
            {workspace.memberships.map((membership) => (
              <Card key={membership.organisation_id}>
                <CardHeader className="gap-3">
                  <CardTitle>
                    <h3>{membership.organisations.name}</h3>
                  </CardTitle>
                  <Badge variant="secondary">
                    {membership.role === "organisation_admin"
                      ? "Organisation admin"
                      : "Moderator"}
                  </Badge>
                  <CardDescription>
                    {membership.role === "organisation_admin"
                      ? "Organisation-wide staff access. Event administration is the next milestone."
                      : "Question access is limited to your assigned sessions."}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

export default function StaffPage() {
  return (
    <div className="page-width flex max-w-3xl flex-col gap-5 py-7">
      <header>
        <p className="text-[19px] font-bold">Majlis Q&A</p>
        <p className="body-copy">Private staff area</p>
      </header>
      <main id="main-content" tabIndex={-1} className="flex flex-col gap-5">
        <h1 className="page-title">Staff workspace</h1>
        <Suspense
          fallback={
            <p className="body-copy" role="status">
              Checking staff access…
            </p>
          }
        >
          <StaffWorkspace />
        </Suspense>
      </main>
    </div>
  );
}
