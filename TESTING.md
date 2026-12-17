# Acceptance checks (spec.md) — run on the live site

Status: not run · pass · fail. Update a row every time a check is run.

Automated (no browser or mic): `npm test` runs `tests/` with Vitest. Covers the answer route: 401 signed out / notice not accepted, 404 for another user's or a deleted interview, 400 bad uploads, 409 already saved or ended, 422 nothing transcribed (no save), 502 storage or AI failure, and time to start / answer length (browser value, whisper fallback). F3.3 adds the next-step rule (forced first follow-up, optional second, last question completes), the question route (first question, unanswered turn returned with no AI call, follow-up input holds the answer, allowed actions per state, completed, bad model output / AI failure → 502 with nothing saved), End interview (ended_early, idempotent, never overwrites completed) and response_ms (validated, saved once). 57 passing Dec 17 (Claude). These do not replace the acceptance checks below.

| # | Check | Covers | Status | Date | Tested by | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Signed out, open Setup and History directly → sign-in page, no content | A1 | not run | | | Local dev Dec 15 (Claude, curl): /setup, /history, /notice, /team → 307 to /; /api/* → 401. Run on live after merge. |
| 2 | New Google account → notice must be accepted before Setup | A2, A4 | not run | | | Needs accounts table (run supabase/migrations/001_accounts.sql) and a never-seen Google account. |
| 3 | 15 s silence mid-answer → turn does not end, transcript has both parts | I2 | not run | | | F3.2: turn ends only on Done or 3:00; nothing listens for silence; live transcript restarts after silence. Not hand-tested yet. |
| 4 | Mention a name/number → follow-up refers to it | I3 | not run | | | F3.3: a follow-up is forced after every main answer; `interviewer-next.v1` must name or quote a specific detail. Automated test: the answer's name and number reach the model's input. Needs a live run. |
| 5 | Finish Short interview → report in 60 s: note+quote per answer, 4 measures, exactly 3 fixes | F1–F4 | not run | | | F4 (Claude, Dec 17): report screen built; quotes checked against transcripts; exactly 3 fixes enforced. Automated: tests/report.test.ts. Not run in a browser. |
| 6 | Say "um" five times → filler count 4, 5 or 6 | F3 | not run | | | Depends on STT decision (b) in ARCHITECTURE.md. F3.2 localhost Dec 16 (Ari), whisper-1 + `stt-fillers.v1`, "um" x5 in one answer: run 1 count 0, run 2 count 5. Inconsistent, not passed; needs more runs (and F4 for the report count). F4 (Claude, Dec 17): filler counter tested (tests/measures.test.ts: five "um" -> 5). Still depends on whisper keeping them. |
| 7 | End after one answer → report for that one answer | I7 | not run | | | F3.3: End interview → `ended_early`, answers kept. Report is F4. F4 (Claude, Dec 17): the report covers answered turns only, so End after one answer gives a one-answer report. Not run. |
| 8 | Sign out/in, open from History → transcript, audio, report unchanged | H1, H2, D1 | not run | | | F2: tables and private `answers` bucket in place (run migrations 002, 003); needs F3–F5. |
| 9 | Fourth interview same day → Start disabled, shows reset time | A3 | not run | | | Day = America/New_York |
| 10 | Second user opens first user's interview address → no content | P1 | not run | | | F2: RLS limits rows and audio to owner/staff. supabase/rls_check.sql passed on live Supabase Dec 16 (Ari). Needs the interview screens. |
| 11 | Team account → Team view shows both users + AI call logs, export downloads | T1, T2 | not run | | | |
| 12 | Block mic, try to start → instructions shown, does not start | Failure cases | not run | | | F3.1: Setup shows how to allow the mic (Chrome/Edge, Safari, OS) and Start stays disabled until the mic check hears a voice. Run on live after merge. |
| 13 | Delete interview → gone from History, in Team view marked deleted | H3, T1 | not run | | | F2: `interviews.deleted_by_user_at` hides it from the owner via RLS, staff still read it. Needs F5 and F7. |
| 14 | Search page source and repo for keys → none | P3 | not run | | | F3.1 local build Dec 16 (Claude): no key pattern, `OPENAI_API_KEY` or `SERVICE_ROLE` in `.next/static`. The key is read only in `src/lib/ai.ts`. |
