import { Badge } from "@/components/ui/badge";
import type { Database } from "@/lib/supabase/database.types";

type SessionStatus = Database["public"]["Enums"]["session_status"];

const LABELS: Record<SessionStatus, string> = {
  open: "Open",
  scheduled: "Not started",
  closed: "Closed",
};

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  return (
    <Badge
      variant={status === "open" ? "success" : "secondary"}
      data-testid="lecture-status"
    >
      {LABELS[status]}
    </Badge>
  );
}
