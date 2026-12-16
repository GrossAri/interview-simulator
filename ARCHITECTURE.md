# Architecture (one page)

Next.js (TypeScript, App Router) on Vercel · Supabase (Google sign-in, Postgres, private Storage) · OpenAI for all AI.
`spec.md` is the source of truth. This page only records how we build it.

## Screens
| Path | Screen | Who |
| --- | --- | --- |
| `/` | Sign-in (landing, one Google button) | everyone |
| `/notice` | Recording notice, must accept once (A4) | signed in |
| `/setup` | Setup: role, length, mic check, interviews left today | signed in |
| `/interview/[id]` | Interview | owner |
| `/report/[id]` | Report + rating (also opened from History) | owner, team |
| `/history` | History | signed in |
| `/team` | Team view, export, summary (placeholder until F7; 404 for users) | team/instructor |

`src/proxy.ts` (Next 16's name for middleware) sends any signed-out request to `/`, except `/` itself and `/auth/callback` (the Google return); signed-out `/api/*` gets 401 (A1). `/auth/signout` is a POST that needs a session, so it is not public.

**Sign-in, notice, roles (F1).** Google → `/auth/callback` → `/setup`. Every signed-in screen calls `requireAccount()` (`src/lib/auth.ts`, via `SignedInShell`): it creates the `accounts` row if missing, sends the user to `/notice` until the notice is accepted (A4), and works out the role on **every request** from `INSTRUCTOR_EMAILS` / `TEAM_EMAILS` (A5, A6), so editing a list in Vercel takes effect without code or a new sign-in. The saved `role` column is only a copy. `/notice`'s "I accept" is a server action that takes the user id from the session, never the form. Team and Instructor are both "staff" (`isStaff`).

## API routes (planned; filled in per feature)
`/auth/callback` (Google OAuth return) · `/api/interviews` (start, cap check) · `/api/turns` (upload answer audio, transcribe, next question) · `/api/tts` · `/api/report` (analyze, retry) · `/api/rating` · `/api/team/export`.

## Tables and audio (D1, F2)
Migrations in `supabase/migrations/`, run in order in Supabase > SQL Editor: `001_accounts.sql` (F1), `002_interviews.sql`, `003_audio_storage.sql`.

| Table | Holds |
| --- | --- |
| `accounts` | Google identity, email, name, role (copy), first sign-in, notice accepted |
| `interviews` | owner, target role, length (`short`/`standard`), status (`in_progress`, `completed`, `ended_early`, `failed`), start/end, `deleted_by_user_at` |
| `turns` | interview, position, kind (`question`/`follow_up`), question text, transcript, STT word timestamps, audio path, recording ms, time to start ms, answer length ms |
| `reports` | interview, per-answer notes with the four measures and flags (jsonb), exactly 3 top fixes (jsonb), prompt version, model. Several per interview allowed; newest shown. A failed analysis writes no row. |
| `report_ratings` | one per report: rater, score 1–5, comment |
| `ai_calls` | interview, turn, step (`question`, `follow_up`, `transcription`, `speech`, `report`), prompt version, model, input, output, response ms, cost USD, error |

- **Reads** go through RLS. A user reads their own rows only while the interview is not deleted by them (H3, P1); staff read everything, deleted included (T1). `ai_calls` is staff-only. Staff = `public.is_staff()`, which reads `accounts.role` (kept in step with the env lists by `getAccount()` on every request).
- **Writes are server-only** (service role, `createAdminClient()`), after `requireAccount()` checks ownership. Users have only `select` grants; grants and policies are written out in the migrations, not left to Supabase defaults.
- **Nothing is erased**: no cascading deletes; user delete sets `deleted_by_user_at`. Deleting a Supabase auth user who has interviews fails on purpose.
- **Audio**: private bucket `answers`, path `<owner_id>/<interview_id>/<turn_id>.<ext>`, 25 MB max, audio types only. Uploads by the server only. Playback by short-lived signed URL made with the user's own session, so storage RLS (owner while not deleted, or staff) decides (P1, P2).
- **D2**: turns keep question text, transcript, word timestamps and timings; reports keep prompt version and model; `ai_calls` keep full input and output. Enough to rerun the analyzer offline and compare reports.

## How a turn flows
1. Server writes the question text to `turns`, OpenAI TTS speaks it; the browser plays it and shows the text.
2. When playback ends the browser starts recording (MediaRecorder). The live transcript on screen is browser speech recognition, display only.
3. User clicks Done answering (or 3:00 passes). Browser uploads the audio and its recording duration.
4. Server stores the audio in Storage, transcribes it (see decision b), computes the measures, saves the turn, then asks the LLM for the follow-up or next question and returns it with TTS audio. Every AI call goes through one helper that writes an `ai_calls` row.

## Decisions (SETUP.1, Dec 15 2026)

**(a) How time to start and answer length are measured.** Hybrid: the browser gives the clock, speech-to-text gives the first word.
- Recording starts the moment the question audio finishes playing, so second 0 of the answer audio = end of the question.
- **Time to start** = `start` of the first word in the STT word timestamps.
- **Answer length** = recording duration (measured in the browser from start to Done answering, also checked against the audio file) − time to start.
- Why: the browser cannot tell when the user's first word happened (silence vs. noise); the server cannot know when Done was clicked except through the recording. Browser speech recognition is not used for any saved number.

**(b) Speech-to-text model: `whisper-1`, `response_format=verbose_json`, `timestamp_granularities[]=word`, with a filler-keeping prompt.**
- Checked against developers.openai.com docs on Dec 15 2026: word timestamps are "only supported for `whisper-1`". The newer recommended `gpt-transcribe` ($0.0045/min) has no word timestamps. `whisper-1` is $0.006/min, takes webm, 25 MB max.
- The docs list "preserving … filler words" as a use of the `prompt` parameter but do not say fillers are kept by default. Whisper is known to drop "um"/"uh" unless prompted, so we send a prompt written with fillers, e.g. `"Umm, so, uh, I mean, like, you know, I was, um, working on it."` The prompt lives in `prompts/` with a version number.
- **Risk for acceptance check 6:** must be verified with a real recording (say "um" five times, expect 4–6) as soon as the transcription route works. If whisper-1 still drops them, fallback: transcribe with `gpt-transcribe` + the same prompt for the saved text and filler count, and keep whisper-1 only for timestamps.
- **Deprecation:** OpenAI shuts down `whisper-1` on **Feb 26 2027**. Fine for v1 (due Dec 17 2026); after that, move timestamps to another source.

**(c) Time zone of the daily cap's "calendar day": America/New_York.** The course, team and deadline are in ET. The cap counts interviews whose start time falls in today's ET date, excluding failed ones; the disabled Start button shows "Resets at 12:00 AM ET".
