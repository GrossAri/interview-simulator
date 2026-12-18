import { getAccount } from "@/lib/auth";
import { fetchAll } from "@/lib/team";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

type Row = Record<string, unknown> & { interview_id?: string | null; id?: string };

// T2: one file with every interview (deleted and failed included) for offline evaluation (D2): accounts,
// turns with transcripts, word timestamps and timings, reports, ratings and the full AI call log.
// No audio: only whether each answer has a recording. Staff only; reads go through RLS as well.
// ?id=<uuid>&id=<uuid> (the Team view's check boxes) exports only those interviews; no id = all.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const picked = new URL(req.url).searchParams.getAll("id").filter((id) => UUID.test(id));
  const only = picked.length ? new Set(picked) : null;
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!account.isStaff) return Response.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  try {
    const [allInterviews, turns, reports, ratings, calls] = await Promise.all([
      fetchAll<Row>((a, b) =>
        supabase
          .from("interviews")
          .select("*, owner:accounts(email, name, role)")
          .order("started_at")
          .range(a, b),
      ),
      fetchAll<Row>((a, b) => supabase.from("turns").select("*").order("interview_id").order("position").range(a, b)),
      fetchAll<Row>((a, b) => supabase.from("reports").select("*").order("created_at").range(a, b)),
      fetchAll<Row>((a, b) => supabase.from("report_ratings").select("*").order("created_at").range(a, b)),
      fetchAll<Row>((a, b) => supabase.from("ai_calls").select("*").order("created_at").range(a, b)),
    ]);

    const interviews = only ? allInterviews.filter((i) => only.has(String(i.id))) : allInterviews;

    const by = (rows: Row[]) => {
      const m = new Map<string, Row[]>();
      for (const r of rows) {
        const k = String(r.interview_id ?? "");
        m.set(k, [...(m.get(k) ?? []), r]);
      }
      return m;
    };
    const turnsBy = by(turns.map(({ audio_path, ...t }) => ({ ...t, has_audio: !!audio_path })));
    const reportsBy = by(reports);
    const callsBy = by(calls);
    const ratingsByReport = new Map(ratings.map((r) => [String(r.report_id), r]));

    const body = {
      exported_at: new Date().toISOString(),
      exported_by: account.email,
      note: "Audio is not included. Times are UTC. Measures are inside reports[].answer_notes[].measures.",
      counts: {
        interviews: interviews.length,
        turns: interviews.reduce((n, i) => n + (turnsBy.get(String(i.id))?.length ?? 0), 0),
        reports: interviews.reduce((n, i) => n + (reportsBy.get(String(i.id))?.length ?? 0), 0),
        ai_calls: interviews.reduce((n, i) => n + (callsBy.get(String(i.id))?.length ?? 0), 0),
      },
      interviews: interviews.map((i) => ({
        ...i,
        turns: turnsBy.get(String(i.id)) ?? [],
        reports: (reportsBy.get(String(i.id)) ?? []).map((r) => ({ ...r, rating: ratingsByReport.get(String(r.id)) ?? null })),
        ai_calls: callsBy.get(String(i.id)) ?? [],
      })),
      ai_calls_without_interview: only ? [] : (callsBy.get("") ?? []),
    };

    const date = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(body, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="interviews-${date}${only ? `-${interviews.length}-selected` : ""}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("Export failed", e);
    return Response.json({ error: `The export failed: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
}
