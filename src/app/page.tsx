import Link from "next/link";
import { AttendeeHeader } from "@/components/attendee/attendee-header";
import { Button } from "@/components/ui/button";

// Attendees arrive by QR code or short address, so the home page only says
// how to reach an event and where staff sign in.
export default function HomePage() {
  return (
    <>
      <AttendeeHeader />
      <main id="main-content" tabIndex={-1} className="page-width pb-10">
        <div className="flex max-w-[580px] flex-col items-start gap-5">
          <h1 className="text-[29px] leading-tight font-bold sm:text-[34px]">
            Private questions for live lectures
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            Scan the QR code at your event to ask a question.
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Questions are anonymous, and only the event&apos;s moderators see
            them. No account needed.
          </p>
          <Button asChild variant="outline">
            <Link href="/auth/sign-in">Staff sign in</Link>
          </Button>
        </div>
      </main>
    </>
  );
}
