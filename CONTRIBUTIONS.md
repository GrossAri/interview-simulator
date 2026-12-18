# Contributions

AI Interview Simulator, MCON 368 AI Engineering (Lander College). Team: **Ari Gross** and **Avi Maltz**.

Both of us wrote code with Claude Code (Anthropic) as a coding assistant. We planned each feature, reviewed and
tested what it wrote, and decided what went in. The work is listed by owner below; the pull requests are on GitHub.

## Ari Gross

- **Repo, deploy and integration:** the repository, Vercel deploys and environment variables, merging and
  deploying the team's work.
- **Sign-in, recording notice and roles** (A1, A2, A4–A6), PR #9. Google sign-in through Supabase, the notice that
  must be accepted before Setup, and Team and Instructor roles read from `TEAM_EMAILS` and `INSTRUCTOR_EMAILS`.
- **Database and private audio storage** (D1, D2), PR #10. Tables, Row Level Security so users only reach their own
  rows and audio, the private `answers` bucket, and the RLS check script run on the live database.
- **Interview loop end to end** (S1–S4, I1–I7), PRs #11–#13:
  - Setup and the first question.
  - Recording an answer, then server-side speech-to-text with word timestamps.
  - Follow-ups that use the answer, the next questions, and End interview.
  - The AI call helper that logs every call.
- **Dark glass theme** (issue #33, from PR #34): a restyle of the whole app in four parts, built on the shared
  design tokens. Glass becomes the default, with Geist fonts, a cyan accent and pill buttons.
- **Fix:** a silent answer was saved as "… …" instead of "nothing transcribed" (PR #15). A further fix rejects text
  that Whisper invents from silence (PR #16).

## Avi Maltz

- **Analyzer and report** (F1–F5, D2), PR #29:
  - A note and a quote for each answer, the four measures and exactly three fixes.
  - The STAR check, rating the report, and retrying a failed report.
- **History, delete and the daily cap** (H1–H3, A3), PR #29. The day is counted in New York time, and failed
  interviews don't count.
- **Failure cases** (PR #29): every AI call is retried once, then the interview is saved as failed and shown plainly.
- **Team view, export and summary** (T1–T3), PR #29. Every user's interviews, AI call logs with cost and errors,
  "Deleted by user" marks, and a JSON export.
- **Extras** (PRs #29–#32):
  - **Interview screen and interviewer:** a call-style interview screen, an optional job description, and debug
    interviews (typed answers, for testing). The interviewer bridges into each new question and closes the
    interview out loud.
  - **Report:** voice analysis (pitch variation and loudness), a highlighted answer player, live transcript and
    interview replay, an overall score and a section sidebar.
  - **Ending:** "Do you have any questions for me?" at the end.
  - **Reach and look:** phone and Firefox support, the marketing home page, and the design language with
    swappable themes.
- **Spec problems document** (`SPEC-ISSUES.md`), the assignment's second deliverable.
- **Acceptance checks** (F8): ran the 14 checks and recorded them in `TESTING.md`.

## Shared

- Planning the order of work and the GitHub Projects board, reviewing each other's pull requests, and testing on
  the live site.
- `ARCHITECTURE.md` and `TESTING.md` were kept up to date by whoever changed the structure or ran a check.
