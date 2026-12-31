"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

// Long enough for a big file on a slow phone connection.
const DOWNLOAD_TIMEOUT_MS = 120_000;

type Outcome = { role: "status" | "alert"; text: string };

const DOWNLOADED: Outcome = {
  role: "status",
  text: "Downloaded. Look in your downloads.",
};
const FAILED: Outcome = {
  role: "alert",
  text: "The file could not be prepared. Check your connection and try again.",
};
const REPLIES: Record<number, Outcome> = {
  204: { role: "status", text: "No questions to download yet." },
  401: {
    role: "alert",
    text: "You have been signed out. Sign in again to download.",
  },
  404: { role: "alert", text: "You no longer have access to this event." },
};

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: Safari may still be reading the file.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function download(eventId: string): Promise<Outcome> {
  try {
    const response = await fetch(`/staff/events/${eventId}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (REPLIES[response.status]) return REPLIES[response.status];
    // Only our own reply names a file. A Wi-Fi sign-in page, for example, can
    // answer 200 with something else.
    const name = /filename="([^"]+)"/.exec(
      response.headers.get("Content-Disposition") ?? "",
    )?.[1];
    if (!response.ok || !name) return FAILED;
    save(await response.blob(), name);
    return DOWNLOADED;
  } catch {
    return FAILED;
  }
}

export function DownloadQuestionsButton({
  eventId,
  describedBy,
}: {
  eventId: string;
  describedBy: string;
}) {
  const [working, setWorking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // A second tap can arrive before React shows the first one.
  const busy = useRef(false);

  async function start() {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setOutcome(null);
    setOutcome(await download(eventId));
    setWorking(false);
    busy.current = false;
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {/* aria-disabled, not disabled, so the button keeps keyboard focus. */}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        aria-disabled={working || undefined}
        aria-describedby={describedBy}
        onClick={start}
      >
        {working ? "Preparing file…" : "Download questions (Excel)"}
      </Button>
      {outcome ? (
        <p role={outcome.role} className="body-copy">
          {outcome.text}
        </p>
      ) : null}
    </div>
  );
}
