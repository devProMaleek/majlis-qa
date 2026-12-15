import Image from "next/image";
import { Brand } from "@/components/brand";

// Event identity from the FINAL attendee frames (12:65, 12:103).
export function AttendeeHeader({
  event,
}: {
  event?: { name: string; description: string };
}) {
  return (
    <header className="page-width flex flex-col gap-6 pt-7 pb-6 sm:flex-row sm:items-center">
      <Brand />
      {event && (
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src="/icons/attendee/book.svg"
            width={22}
            height={22}
            alt=""
            unoptimized
            className="shrink-0"
          />
          <div className="flex min-w-0 flex-col gap-[3px]">
            <p className="text-[15px] leading-tight font-semibold break-words">
              {event.name}
            </p>
            {event.description && (
              <p className="text-xs leading-snug break-words text-muted-foreground">
                {event.description}
              </p>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
