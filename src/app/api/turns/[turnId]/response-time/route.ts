import { getAccount } from "@/lib/auth";
import { getOwnInterview, isUuid } from "@/lib/interviews";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const MAX_MS = 600_000;

// POST { response_ms }: I4. How long the interviewer took to start speaking this turn, in ms from the user's
// Done answering on the turn before to the moment this turn's spoken question started. Measured in the browser.
// Saved once: a replay never overwrites the first measurement. Owner only (P1).
export async function POST(req: Request, ctx: RouteContext<"/api/turns/[turnId]/response-time">) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { turnId } = await ctx.params;
  if (!isUuid(turnId)) return Response.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const { data: turn, error } = await supabase
    .from("turns")
    .select("id, interview_id, position")
    .eq("id", turnId)
    .maybeSingle();
  if (error) return Response.json({ error: `Could not load the question: ${error.message}` }, { status: 500 });
  if (!turn || !(await getOwnInterview(account.id, turn.interview_id))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (turn.position === 1) return Response.json({ error: "The first question has no response time." }, { status: 400 });

  const body = await req.json().catch(() => null);
  const ms = body?.response_ms;
  if (!Number.isInteger(ms) || ms < 0 || ms > MAX_MS) {
    return Response.json({ error: "response_ms must be a whole number of milliseconds." }, { status: 400 });
  }

  const { data: saved, error: saveError } = await createAdminClient()
    .from("turns")
    .update({ response_ms: ms })
    .eq("id", turn.id)
    .is("response_ms", null)
    .select("id")
    .maybeSingle();
  if (saveError) return Response.json({ error: `Could not save the response time: ${saveError.message}` }, { status: 500 });
  if (!saved) return Response.json({ error: "The response time is already saved." }, { status: 409 });
  return Response.json({ saved: true });
}
