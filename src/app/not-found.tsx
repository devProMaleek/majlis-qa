import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="page-width flex min-h-dvh max-w-xl flex-col items-start justify-center gap-5"
    >
      <p className="text-sm font-semibold text-muted-foreground">
        Majlis Q&A · 404
      </p>
      <h1 className="page-title">Page not found</h1>
      <p className="body-copy">
        Check the event link, or scan the QR code at your event again.
      </p>
      <Button asChild>
        <Link href="/">Go to the home page</Link>
      </Button>
    </main>
  );
}
