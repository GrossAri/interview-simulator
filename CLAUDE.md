# AI Interview Simulator — project guide for Claude

## What this is
MCON 368 AI Engineering (Lander College) team project. Team: Ari Gross and Avi Maltz.
**`spec.md` is the source of truth** (the professor's v1 spec). Build exactly that, nothing more.
Due: deployed on a live URL by **Thu Dec 17, 11:59 PM ET**. Aim to finish early.
**Done = all 14 acceptance checks in `spec.md` pass on the live site.**

## Stack (decided; don't re-research)
- **Next.js (TypeScript) on Vercel.** API routes are the testable back end; HTTPS by default.
- **Supabase:** Google sign-in, Postgres, private Storage bucket for audio.
  Use Row Level Security so users only reach their own rows and files (P1, P2).
- **OpenAI** for all AI: speech-to-text with word timestamps (saved transcript,
  filler counts, time to start), text-to-speech (interviewer voice), and an LLM
  for the interviewer and the analyzer. One vendor, one key.
- **Live on-screen transcript:** browser speech recognition, display only.
  The saved transcript always comes from server-side speech-to-text.
- Team/Instructor emails live in an env var (`TEAM_EMAILS`), not in code (A6).
- All secrets in env vars only (`.env.local`, Vercel settings). Never commit them (P3).

## How we work
- The team must understand and test the system, not read every line.
  Keep it small and conventional. Prefer fewer files and clear names over cleverness.
- Before coding a feature, show a short plan (plan mode). After coding, say which
  spec items it covers (for example "covers I2, I6") and how to test it by hand.
- Keep `TESTING.md`: one row per acceptance check, with status, date, who tested,
  and notes. Update it whenever a check is run.
- Keep `ARCHITECTURE.md` to one page: the screens, API routes, tables, and how a
  turn flows from microphone to saved record. Update it when the structure changes.
- Prompts live in files under `prompts/` with a version number in the name.
  The version is written to the AI call log (D2).
- Every AI call goes through one helper that writes the AI call log row,
  including errors, time, and cost.
- Never fake success. If a step failed, show and save it as failed (Failure cases).
- Small commits with clear messages. One branch and PR per feature, linked to
  its GitHub issue.

## Ownership (for issues and CONTRIBUTIONS.md)
- **Ari:** repo, deploy, auth/roles/notice, database and storage, interview loop,
  history/delete/cap, failure cases, AI call log, integration.
- **Avi:** Team view, export, and summary (T1–T3), analyzer/report quality
  (F2–F4, measures), running the acceptance checks.
- **Vocal tone analysis is NOT in v1.** Start it only after all 14 checks pass.

## Order of work
1. Skeleton deployed to Vercel, Google sign-in, notice, roles. (A1–A6)
2. Database tables + private audio storage. (D1)
3. Interview loop end to end, saved. (S1–S4, I1–I7)
4. Analyzer and report, rating, retry. (F1–F5, D2)
5. History, delete, daily cap. (H1–H3, A3)
6. Failure cases and AI call log.
7. Team view, export, summary. (T1–T3)
8. Run all 14 checks on the live site, fix, write CONTRIBUTIONS.md.
