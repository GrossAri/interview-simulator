import { getAccount } from "@/lib/auth";
import { checkJobDescription, cleanJobDescription } from "@/lib/jobDescription";

// POST { text }: is this a job description? -> { ok: true, title } or { ok: false, reason }. Signed-in users only
// (each check is an AI call). Setup calls it when the pasted text stops changing.
export async function POST(req: Request) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const text = cleanJobDescription(body?.text);
  try {
    return Response.json(await checkJobDescription(text));
  } catch (e) {
    console.error("Job description check failed", e);
    // Before migration 006 the AI call log does not accept the "job_check" step: say so instead of blaming the AI.
    if (String(e).includes("ai_calls_step_check")) {
      return Response.json(
        { error: "Job descriptions need a database update first (migration 006). You can start without one." },
        { status: 503 },
      );
    }
    return Response.json(
      { error: "The job description could not be checked just now (the AI service failed). Try again." },
      { status: 502 },
    );
  }
}
