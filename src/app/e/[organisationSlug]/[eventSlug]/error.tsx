"use client";

import { Button } from "@/components/ui/button";

// Shown when the event lookup fails (for example the database is unreachable),
// so an attendee gets a way to try again instead of a blank error.
export default function EventError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="page-width flex min-h-dvh max-w-xl flex-col items-start justify-center gap-5"
    >
      <p className="text-sm font-semibold text-muted-foreground">Majlis Q&A</p>
      <h1 className="page-title">This event page didn&apos;t load</h1>
      <p className="body-copy">Check your connection, then try again.</p>
      <Button type="button" onClick={() => retry()}>
        Try again
      </Button>
    </main>
  );
}
