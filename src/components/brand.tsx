import Image from "next/image";

// Logo and name from the FINAL frames (attendee 12:65 and 12:103, moderator
// 12:136 and 12:194).
export function Brand() {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <span className="flex rounded-[11px] bg-primary p-2.5">
        <Image
          src="/icons/attendee/messages.svg"
          width={19}
          height={19}
          alt=""
          unoptimized
        />
      </span>
      <div className="flex flex-col gap-[3px]">
        <p className="text-base leading-tight font-bold">Majlis Q&A</p>
        <p className="text-[9px] leading-tight font-semibold text-muted-foreground uppercase">
          Live lecture questions
        </p>
      </div>
    </div>
  );
}
