import { getAccount } from "@/lib/auth";
import { getOwnInterview } from "@/lib/interviews";
import { createAdminClient } from "@/lib/supabase/admin";

// POST: End interview (I7). An interview in progress becomes ended_early; answers already saved stay, and the
// report (F4) covers them. Idempotent: an interview that already ended keeps its status (completed is never
// turned into ended_early) and that status is returned. Owner only (P1).
export async function POST(_req: Request, ctx: RouteContext<"/api/interviews/[id]/end">) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  const interview = await getOwnInterview(account.id, id);
  if (!interview) return Response.json({ error: "Not found" }, { status: 404 });

  const admin = createAdminClient();
  const { error } = await admin
    .from("interviews")
    .update({ status: "ended_early", ended_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "in_progress");
  if (error) return Response.json({ error: `Could not end the interview: ${error.message}` }, { status: 500 });

  const { data, error: readError } = await admin.from("interviews").select("status").eq("id", id).single();
  if (readError || !data) {
    return Response.json({ error: `Could not end the interview: ${readError?.message}` }, { status: 500 });
  }
  return Response.json({ ended: true, status: data.status });
}
