import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ACTION_LABEL,
  allowedActions,
  STATUS_LABEL,
  type ModerationQuestion,
  type QuestionAction,
  type QuestionStatus,
} from "@/lib/moderation/queue";
import { cn } from "@/lib/utils";

const STATUS_BADGE: Record<
  QuestionStatus,
  "default" | "secondary" | "outline" | "success"
> = {
  new: "default",
  selected: "success",
  answered: "secondary",
  dismissed: "outline",
};

// Attendee text is shown as text only, keeps its line breaks, wraps even an
// unbroken 1,000-character word, and takes its direction from its content.
const bodyText = "whitespace-pre-wrap [overflow-wrap:anywhere]";

export type QuestionMeta = { number: number; received: string };

function StatusBadge({ status }: { status: QuestionStatus }) {
  return <Badge variant={STATUS_BADGE[status]}>{STATUS_LABEL[status]}</Badge>;
}

export function QuestionActions({
  question,
  disabled,
  onAction,
  wide = false,
}: {
  question: ModerationQuestion;
  disabled: boolean;
  onAction: (action: QuestionAction) => void;
  wide?: boolean;
}) {
  const [primary, ...others] = allowedActions(question.status);
  return (
    <div className={cn("flex flex-wrap gap-2", wide && "flex-col gap-3")}>
      <Button
        type="button"
        size={wide ? "lg" : "sm"}
        disabled={disabled}
        onClick={() => onAction(primary)}
        className={cn(wide && "h-auto justify-between px-5 py-[15px]")}
      >
        {ACTION_LABEL[primary]}
        {wide && (
          <Image
            src="/icons/attendee/arrow.svg"
            width={18}
            height={18}
            alt=""
            unoptimized
          />
        )}
      </Button>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map((action) => (
            <Button
              key={action}
              type="button"
              variant="outline"
              size={wide ? "default" : "sm"}
              disabled={disabled}
              onClick={() => onAction(action)}
            >
              {ACTION_LABEL[action]}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

// A card in the list (FINAL 12:194). Phones act on the card; laptops open the
// question in the detail panel instead.
export function LiveQuestionCard({
  question,
  meta,
  open,
  actionsDisabled,
  onOpen,
  onAction,
}: {
  question: ModerationQuestion;
  meta: QuestionMeta;
  open: boolean;
  actionsDisabled: boolean;
  onOpen: () => void;
  onAction: (action: QuestionAction) => void;
}) {
  const heading = `#${meta.number} · ${meta.received}`;
  return (
    <li
      className={cn(
        "relative flex flex-col gap-[9px] rounded-xl border bg-card p-[18px]",
        open && "lg:border-primary",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base leading-snug font-semibold">
          <span className="lg:hidden">{heading}</span>
          <button
            type="button"
            onClick={onOpen}
            aria-current={open ? "true" : undefined}
            className="hidden min-h-11 text-left after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-primary lg:inline"
          >
            <span className="sr-only">Open question </span>
            {heading}
          </button>
        </h3>
        <StatusBadge status={question.status} />
      </div>
      <p
        dir="auto"
        className={cn(bodyText, "text-[13px] leading-relaxed text-muted-foreground")}
      >
        {question.body}
      </p>
      <div className="lg:hidden">
        <QuestionActions
          question={question}
          disabled={actionsDisabled}
          onAction={onAction}
        />
      </div>
    </li>
  );
}

// The open question on a laptop (FINAL 12:136). It stays in view while the list
// scrolls. One too long for the window scrolls inside the panel with its actions
// held at the bottom, and is keyed so the next one starts at the top.
export function QuestionDetail({
  question,
  meta,
  actionsDisabled,
  onAction,
}: {
  question: ModerationQuestion | undefined;
  meta: QuestionMeta | undefined;
  actionsDisabled: boolean;
  onAction: (action: QuestionAction) => void;
}) {
  return (
    <section
      key={question?.id}
      aria-label="Question details"
      className="sticky top-6 hidden max-h-[calc(100dvh-3rem)] min-w-0 flex-col gap-[18px] self-start overflow-y-auto rounded-[14px] border bg-card px-6 pt-6 lg:flex"
    >
      {question && meta ? (
        <>
          <div className="flex flex-wrap items-center gap-3.5">
            <StatusBadge status={question.status} />
            <p className="text-xs text-muted-foreground">
              #{meta.number} · Received {meta.received.toLowerCase()}
            </p>
          </div>
          <p
            dir="auto"
            className={cn(bodyText, "text-[29px] leading-tight font-semibold")}
          >
            {question.body}
          </p>
          <p className="text-[13px] text-muted-foreground">
            Submitted anonymously · Only authorised moderators can view this
            question.
          </p>
          <div className="sticky bottom-0 -mt-[18px] bg-card pt-[18px] pb-6">
            <QuestionActions
              question={question}
              disabled={actionsDisabled}
              onAction={onAction}
              wide
            />
          </div>
        </>
      ) : (
        <p className="body-copy pb-6">Choose a question to see it in full here.</p>
      )}
    </section>
  );
}
