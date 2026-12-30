import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { isUuid } from "@/lib/auth/access";
import {
  buildQuestionWorkbook,
  questionExportSchema,
  questionFileName,
  usableTimeZone,
} from "@/lib/export/question-workbook";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (status: number) =>
  new Response(null, { status, headers: PRIVATE });

/**
 * Downloads an event's questions as an Excel file. The database decides which
 * lectures the caller gets and records the download, so this is a POST: a link
 * could be opened by a prefetch, and the staff cookies are SameSite=Lax, which
 * keeps other sites from sending it.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/staff/events/[eventId]/questions">,
) {
  const { eventId } = await params;
  if (!isUuid(eventId)) return answer(404);
  const body: unknown = await request.json().catch(() => null);
  const timeZone = usableTimeZone(
    (body as { timeZone?: unknown } | null)?.timeZone,
  );

  try {
    const supabase = await createServerSupabaseClient();
    // Not requireIdentity, which redirects: a download needs a status.
    const { data, error: authError } = await supabase.auth.getUser();
    if (isAuthRetryableFetchError(authError)) return answer(503);
    if (authError || !data.user) return answer(401);

    const exported = await supabase.rpc("export_event_questions", {
      target_event_id: eventId,
    });
    if (exported.error?.code === "42501") return answer(404);
    if (exported.error) throw exported.error;
    const { event_slug, questions } = questionExportSchema.parse(exported.data);
    if (questions.length === 0) return answer(204);

    return new Response(await buildQuestionWorkbook(questions, timeZone), {
      headers: {
        ...PRIVATE,
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${questionFileName(event_slug, new Date(), timeZone)}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    // Only the kind of failure: a message could quote a question.
    const { name, code } = error as { name?: string; code?: string };
    console.error("Question export failed", name, code);
    return answer(500);
  }
}
