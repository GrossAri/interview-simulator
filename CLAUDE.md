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

## Session workflow
Work is split into feature branches, numbered in the order of work:
F1 feat/01-auth-roles (A1–A6) · F2 feat/02-db-storage (D1)
F3 feat/03-interview-loop (S1–S4, I1–I7) · F4 feat/04-report (F1–F5, D2)
F5 feat/05-history-cap (H1–H3, A3) · F6 feat/06-failures-ai-log
F7 feat/07-team-view (T1–T3, Avi) · F8 feat/08-acceptance-checks
Session names: "FN.M - task" (Mth session on branch N; a branch may span
several sessions) or "SETUP.N - task" (setup or audit, no feature branch).
Each session is reviewed in a Cowork thread named "Review <session name>".

Every session:
1. Confirm the session name, branch and goal from the starter prompt.
   Work only on that branch. One GitHub issue per feature and one PR per
   branch; the PR opens in the branch's last session. A big feature may be
   split into numbered slice branches feat/NN-topic-M (each made from main
   after the previous slice merges), one PR each: slice PRs say "Refs #N",
   only the last slice's PR says "Closes #N". SETUP sessions that are audits
   change no files.
2. Plan first (plan mode): files to touch, spec IDs covered, how to test by
   hand. Wait for OK before coding.
3. Stay in scope. List out-of-scope findings at the end; don't do them.
4. Never fake success. No secrets in code or the browser (P3). Every AI call
   goes through the single logging helper (D2).
5. Small commits. Update TESTING.md / ARCHITECTURE.md when affected.
   No other new .md files.
6. Ask rather than guess where the spec is silent.
7. End by printing:
   ## Handoff: <session name>
   - Branch / PR / issue:
   - Spec IDs covered (and acceptance checks this should make pass):
   - What changed (files, tables, routes, env vars):
   - How to test by hand, step by step:
   - Verified myself vs. not yet verified:
   - Known gaps, risks, out-of-scope findings:
   - Decisions made (and why):
   - Next session: <name + goal>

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
