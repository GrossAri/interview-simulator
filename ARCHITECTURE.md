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
| `/report/[id]` | Report: 3 fixes, per-answer note + quote + four measures, transcript and audio; rating; Retry (F4) | owner, staff |
| `/history` | History (F5): own interviews newest first with date, role, length, status; open the report, continue one in progress, delete with a confirm | signed in |
| `/team` | Team view (F7): summary, every user's interviews (deleted and failed included, marked), each opens the report with its AI call log; JSON export (404 for users) | team/instructor |

`src/proxy.ts` (Next 16's name for middleware) sends any signed-out request to `/`, except `/` itself and `/auth/callback` (the Google return); signed-out `/api/*` gets 401 (A1). `/auth/signout` is a POST that needs a session, so it is not public.

**Sign-in, notice, roles (F1).** Google → `/auth/callback` → `/setup`. Every signed-in screen calls `requireAccount()` (`src/lib/auth.ts`, via `SignedInShell`): it creates the `accounts` row if missing, sends the user to `/notice` until the notice is accepted (A4), and works out the role on **every request** from `INSTRUCTOR_EMAILS` / `TEAM_EMAILS` (A5, A6), so editing a list in Vercel takes effect without code or a new sign-in. The saved `role` column is only a copy. `/notice`'s "I accept" is a server action that takes the user id from the session, never the form. Team and Instructor are both "staff" (`isStaff`).

## API routes
Built: `POST /api/interviews/[id]/question` (the current turn: returns an unanswered turn as is, so a reload never asks something new; once it is answered, makes the next one, or marks the interview `completed` and returns `{ done, status }`) · `GET /api/turns/[turnId]/speech` (the turn's question as mp3, one TTS call per request; the browser fetches it once per turn and plays the blob) · `POST /api/turns/[turnId]/answer` (multipart `audio` + `recording_ms` + optional `speech_start_ms`; stores, transcribes and saves one answer; 422 `nothing_transcribed` if nothing was heard; 409 if already saved) · `POST /api/interviews/[id]/end` (End interview: `in_progress` → `ended_early`; idempotent, never changes `completed`) · `POST /api/turns/[turnId]/response-time` (`{ response_ms }`, I4, saved once).
Start is a server action (`src/app/setup/actions.ts`), not a route. Every route checks the session and the notice, then `getOwnInterview()` (`src/lib/interviews.ts`): owner only, not deleted, otherwise 404 (P1).
F4: `POST /api/interviews/[id]/report` runs the analyzer for an ended interview, or returns the newest report; the Retry button calls it again. The rating is a server action (`src/app/report/[id]/actions.ts`, owner only, one per report, a new one replaces it). F7: `GET /api/team/export` (staff only) downloads every interview as one JSON file: account, turns (transcript, word timestamps, timings, `has_audio` instead of audio), reports with ratings, and the full AI call log (T2, D2). Team view and export read through RLS in pages of 1000 rows (`src/lib/team.ts`).

## Tables and audio (D1, F2)
Migrations in `supabase/migrations/`, run in order in Supabase > SQL Editor: `001_accounts.sql` (F1), `002_interviews.sql`, `003_audio_storage.sql`, `004_turn_response_ms.sql` (F3.3).

| Table | Holds |
| --- | --- |
| `accounts` | Google identity, email, name, role (copy), first sign-in, notice accepted |
| `interviews` | owner, target role, length (`short`/`standard`), status (`in_progress`, `completed`, `ended_early`, `failed`), start/end, `deleted_by_user_at` |
| `turns` | interview, position, kind (`question`/`follow_up`), question text, transcript, STT word timestamps, audio path, recording ms, time to start ms, answer length ms, response ms (I4) |
| `reports` | interview, per-answer notes with the four measures and flags (jsonb), exactly 3 top fixes (jsonb), prompt version, model. Several per interview allowed; newest shown. A failed analysis writes no row. |
| `report_ratings` | one per report: rater, score 1–5, comment |
| `ai_calls` | interview, turn, step (`question`, `follow_up`, `transcription`, `speech`, `report`), prompt version, model, input, output, response ms, cost USD, error |

- **Reads** go through RLS. A user reads their own rows only while the interview is not deleted by them (H3, P1); staff read everything, deleted included (T1). `ai_calls` is staff-only. Staff = `public.is_staff()`, which reads `accounts.role` (kept in step with the env lists by `getAccount()` on every request).
- **Writes are server-only** (service role, `createAdminClient()`), after `requireAccount()` checks ownership. Users have only `select` grants; grants and policies are written out in the migrations, not left to Supabase defaults.
- **Nothing is erased**: no cascading deletes; user delete sets `deleted_by_user_at`. Deleting a Supabase auth user who has interviews fails on purpose.
- **Audio**: private bucket `answers`, path `<owner_id>/<interview_id>/<turn_id>.<ext>`, 25 MB max, audio types only. Uploads by the server only. Playback by short-lived signed URL made with the user's own session, so storage RLS (owner while not deleted, or staff) decides (P1, P2).
- **D2**: turns keep question text, transcript, word timestamps and timings; reports keep prompt version and model; `ai_calls` keep full input and output. Enough to rerun the analyzer offline and compare reports.

## How a turn flows
1. Setup's Start inserts the `interviews` row (in_progress) and opens `/interview/[id]`. The page POSTs `/question`: the LLM writes the question (`prompts/interviewer.v1.md`), the server saves it to `turns`, and the page shows the text. Then it fetches `/speech` once, decodes the mp3 and plays it through Web Audio with a 300 ms lead-in of silence ("Interviewer is speaking"): the mp3 has no leading silence, and without the lead-in the sound output dropped the first word or two while waking up. If the browser blocks sound, a "Play question" button appears.
2. The page gets the microphone before the question plays, so recording (MediaRecorder, `useAnswerRecorder.ts`) starts the instant playback ends: webm/opus on Chrome/Edge, mp4 on Safari, 64 kbps (3 min ≈ 1.4 MB, under Vercel's 4.5 MB request limit). A timer shows m:ss / 3:00, warns at 2:30 and ends the turn at 3:00 (I6). The live transcript is browser speech recognition, display only, restarted whenever the browser stops it after silence, and the user can hide it (I5). Nothing listens for silence (I2).
3. User clicks Done answering (or 3:00 passes). Browser uploads the audio, its recording duration and when speech started (decision a) to `/answer`, keeping the recording in memory so Try again re-sends it.
4. Server stores the audio in Storage first (`contentType` `audio/webm` or `audio/mp4`, upsert), then transcribes it (decision b). Nothing heard (empty, no words, or whisper echoing its prompt) → 422; the page asks the user to answer again and replays the question from memory before recording (no new TTS call). Otherwise it saves transcript, words, audio path, recording ms, time to start and answer length (decision a) on the turn, only if the turn has no answer yet, and returns the transcript.
5. The moment the answer is saved the page POSTs `/question` again ("Interviewer is thinking…"). The next turn comes from one rule, `nextStep()` in `src/lib/interviews.ts`: after a main answer a follow-up is forced; after follow-up 1 the model chooses a second follow-up or moves on; after follow-up 2 it moves on. Moving on = the next main question, or, after the last one, `completed` (no AI call when nothing is left to choose). So every main question gets 1 or 2 follow-ups (I3) and every turn costs one LLM call. Prompt `prompts/interviewer-next.v1.md` with Structured Outputs: `{ action, text }`, the allowed actions are the JSON schema's enum, spoken text at most about 40 words. Its input is the role, the earlier main questions (for variety) and the current thread in full (questions and answers), not earlier answers. The log row's step is set to `follow_up` or `question` by what the model chose. Then `/speech` and playback as in step 1. One AudioContext serves the whole interview (Done answering resumes it inside the click), so later questions play without another click.
6. **I4**: the page notes Done answering and, when the next turn's voice starts (after the 300 ms lead-in), POSTs `response_ms` to `/response-time` (`turns.response_ms`, on the new turn). The console shows `[I4] response_ms=… · upload + transcription … · next-question call … · TTS fetch + decode … · playback start …`. A turn with a failure or "answer again" gets no value (it would measure the failure). Not shown on screen.
7. **End interview** (always on screen, with a confirm): stops the voice, waits for an answer already being uploaded, drops an answer still being recorded, then POSTs `/end` → `ended_early`. The screen says ended only after the server did. The page logs live-transcript timing (`[live …]`) in development, or on any site with `?debug=live`.
Every AI call goes through one helper that writes an `ai_calls` row.

## Decisions (SETUP.1, Dec 15 2026)

**(a) How time to start and answer length are measured.** The browser gives the clock and the first sound; speech-to-text is the fallback. (Changed in F3.2, Dec 16 2026.)
- Recording starts the moment the question audio finishes playing, so second 0 of the answer audio = end of the question.
- **Time to start** = the first moment the browser's mic level stays above `SPEECH_RMS` 0.02 (the Setup mic-check threshold) for about 150 ms, in ms after recording started (`useAnswerRecorder.ts`), sent as `speech_start_ms` with the upload. If the browser detected no speech but whisper returned words, the server falls back to `start` of the first word in the STT word timestamps. Whisper's word times are always kept in `turns.words`.
- **Answer length** = recording duration (measured in the browser from start to Done answering, also checked against the audio file) − time to start.
- Why changed: in a hand test whisper put a leading "Um" at 8.02 s when the audio shows speech starting at 6.00 s (whisper stretches and delays fillers after silence). The mic-level rule gives 6.0 s on that recording. The level is measured from the raw audio, not speech recognition; browser speech recognition is still not used for any saved number. A cough or loud noise before the answer would count as the start.

**(b) Speech-to-text model: `whisper-1`, `response_format=verbose_json`, `timestamp_granularities[]=word`, with a filler-keeping prompt.**
- Checked against developers.openai.com docs on Dec 15 2026: word timestamps are "only supported for `whisper-1`". The newer recommended `gpt-transcribe` ($0.0045/min) has no word timestamps. `whisper-1` is $0.006/min, takes webm, 25 MB max.
- The docs list "preserving … filler words" as a use of the `prompt` parameter but do not say fillers are kept by default. Whisper is known to drop "um"/"uh" unless prompted, so we send a prompt written with fillers, e.g. `"Umm, so, uh, I mean, like, you know, I was, um, working on it."` The prompt lives in `prompts/` with a version number.
- **Risk for acceptance check 6:** must be verified with a real recording (say "um" five times, expect 4–6) as soon as the transcription route works. If whisper-1 still drops them, fallback: transcribe with `gpt-transcribe` + the same prompt for the saved text and filler count, and keep whisper-1 only for timestamps.
- **Deprecation:** OpenAI shuts down `whisper-1` on **Feb 26 2027**. Fine for v1 (due Dec 17 2026); after that, move timestamps to another source.

**(c) Time zone of the daily cap's "calendar day": America/New_York.** The course, team and deadline are in ET. The cap counts interviews whose start time falls in today's ET date, excluding failed ones; the disabled Start button shows "Resets at 12:00 AM ET".

## AI helper and models (F3.1, Dec 16 2026)
`src/lib/ai.ts` is the only place that calls OpenAI or reads `OPENAI_API_KEY` (server only, P3). Every call goes through `logged()`, which writes one `ai_calls` row with step, prompt version, model, input, output, response ms, cost and error, on success and on failure (D2). SDK retries are off (`maxRetries: 0`), so each real call is logged; the retry-once rule comes in F6. Each model name is one constant there, so a switch is a one-line edit. Prices checked on developers.openai.com Dec 16 2026.
- **Interviewer LLM: `gpt-6.1-terra`**, Responses API (recommended for new projects), `reasoning.effort: "none"` (the lowest it supports) for speed (I4). $1 / $5 per 1M input / output tokens; cost is computed from the returned token usage. Chosen over `gpt-6-luna` ($0.10 / $0.50) for follow-ups that refer to specifics (check 4). We may try luna for follow-ups once F3.3 works, and keep it only if check 4 still passes every time. **Analyzer (F4)**: the same model through `generateText`, with `reasoning.effort: "low"`, a 45 s timeout and a strict JSON schema (`prompts/analyzer.v1.md`, STAR as the yardstick).
- **Voice: `tts-1`**, `/v1/audio/speech`, voice `alloy`, mp3. $15 per 1M characters, so the logged cost is exact (characters × price). Lowest latency of the TTS models. **Shuts down Jan 6 2027** (with `tts-1-hd` and `gpt-4o-mini-tts`; the replacement is the Realtime API). That is after the Dec 17 deadline, so it is fine for v1.
- **Speech-to-text: `whisper-1`** (F3.2), step `transcription`, prompt `prompts/stt-fillers.v1.md`, `verbose_json` with word timestamps. Cost = audio minutes × $0.006 (from whisper's `duration`). Timeout 45 s, below the answer route's `maxDuration` of 60 s, so a slow call is logged as failed rather than cut off.
- Prompts are read from `prompts/` at run time; `next.config.ts` `outputFileTracingIncludes` ships them with the API routes on Vercel.

## Report (F4, Dec 17 2026)
- **Measures in code** (`src/lib/measures.ts`, pure, tested): filler count by the spec's list ("like" only as a filler, not "I'd like"; "kind of" not after "what"/"the"), fillers per minute (an answer under 10 s counts as 10 s), answer length and time to start from the turn's saved columns, and the flags (> 5 per minute, < 30 s or > 2 min, > 10 s). Rambling is the analyzer's call, with a quote. Extras, labeled as such: pace in words per minute and pauses of 3 s or more, from the word timestamps.
- **Analyzer** (`src/lib/report.ts`): one call with every answered turn (unanswered ones are skipped). Its output is checked before anything is saved: a note for every answer, exactly 3 fixes each pointing to a real answer, and every quote really in that answer's transcript (exact match ignoring case and punctuation, else the transcript sentence sharing at least 60% of the quote's meaningful words, else rejected). A failed or rejected call saves nothing; the screen says so and offers Retry. The raw output is in `ai_calls`.
- **Stored** in `reports.answer_notes` (per answer: turn id, note, quote, strength, STAR coverage, rambling + reason + quote, the measures) and `reports.top_fixes`, with prompt version and model (D2).

## History, delete, daily cap (F5, Dec 17 2026)
- **History** reads the user's own interviews through RLS (deleted ones are hidden by the policy too). Delete is a server action (`src/app/history/actions.ts`): owner only, sets `deleted_by_user_at`, nothing is erased; Team view still lists it, marked (H3).
- **Daily cap** (`src/lib/cap.ts`): starts since midnight New York time, counted with the service role so deleted interviews still count; failed ones do not; staff are exempt. Setup shows "N of 3 left today"; at the cap Start is disabled with "Resets at 12:00 AM ET", and the Start action checks again on the server (A3).
- **Abandoned interviews** (`src/lib/lifecycle.ts`): an interview still `in_progress` with no new turn or answer for 15 minutes becomes `ended_early` (end time = last activity) when History, Setup or Team view is opened.

## Failure cases (F6, Dec 17 2026)
- **Retry once**: every AI call goes through `loggedWithRetry()` in `src/lib/ai.ts`; each attempt is its own `ai_calls` row (the second has `attempt: 2` in its input).
- **Then failed**: if the next question, the interviewer's voice or a transcription still fails, the route calls `failInterview()` (`src/lib/lifecycle.ts`): status `failed` (only from `in_progress`), a plain message and `code: "interview_failed"`. The screen shows it with a link to History and no Try again. A transcription failure keeps the stored audio's path on the turn. Failed interviews do not count toward the cap.
- **Not AI**: a storage or connection error keeps the turn's Try again (the recording is kept in the browser). The report is different by the spec: nothing is saved and the Report screen offers Retry. The analyzer has 2 x 25 s.
- **Connection lost / tab closed**: see F5 (abandoned interviews become ended early).

## Voice analysis (extra, not in the v1 spec)
- While the user answers, `useAnswerRecorder` runs a second mic meter for the whole answer (separate from the speech-start detector): about 20 readings a second; for each voiced reading the loudness in dB and the pitch by autocorrelation (`src/lib/voice.ts`, 70–400 Hz).
- Only a summary is sent with the answer and saved in `turns.voice` (migration `005_turn_voice.sql`): typical pitch, pitch variation in semitones (under 1.5 = monotone), loudness variation. Saved after the answer, separately, so a missing column never costs an answer.
- The report shows it under each answer labeled "Voice (extra)" and the analyzer gets it as a measure. Delivery extras from the word timestamps (pace, pauses of 3 s or more) are in `measures.ts`.

## Interview UX, job description, redesign (extras, Dec 17 2026; branch feat/11-interview-ux)
- **Look:** one dark theme for every screen (`globals.css`: `card`, `btn-*`, `field`, `pill` utilities; html has class `dark`). Top bar in `SignedInShell` with `components/NavLinks` and `components/Logo`.
- **Interview screen:** a call layout. `CallTiles.tsx`: the interviewer avatar (rings follow its voice through an AnalyserNode on playback) fills the stage; the user's camera is a corner window (display only: never recorded or uploaded). The right panel is the conversation for both speakers: the question streams in word by word while it is spoken, the user's live words show as their bubble (browser speech recognition, display only), then the saved transcript. Space = Done answering. A reload rebuilds the conversation from saved turns. Only Done (or 3:00) ends a turn (I2).
- **Interviewer prompts v2:** `interviewer.v2` (a short spoken welcome), `interviewer-next.v2` (the whole conversation as context; answers pushback in one sentence and rewords; steers an off-topic answer back once, then moves on; uses the job description).
- **Job description:** optional on Setup; checked once on Start (`src/lib/jobDescription.ts`, prompt `job-check.v1`, AI log step `job_check`). Not a job description → the interview does not start and the user is told why. Saved on `interviews.job_description` (migration `006_job_description.sql`, which also allows the new log step). Fills an empty target role with the job title.
- **Debug interviews** (`src/lib/debug.ts`): staff only, and only on localhost unless `ALLOW_DEBUG_INTERVIEWS=1`. No microphone, no voice, typed answers saved with simulated word timings, so the loop can be tested without a mic or by a browser tool. Not available to users (I2 holds).


### End of the interview: "Any questions for me?" (migration 007)
After the last main question (and its follow-ups) the question route adds a turn of kind `your_questions` with fixed words ("Before we wrap up, do you have any questions for me…"), no AI call. Its answer is recorded like any other. The next call to the question route makes one AI call (`step: closing`, `prompts/interviewer-closing.v1.md`): the interviewer answers the candidate's questions honestly (a practice interviewer: no invented company facts) and closes. The words are saved on the turn (`turns.reply_text`), and the interview completes. The screen speaks them through `/api/turns/{id}/speech?part=reply`, falling back to the fixed `public/closing.mp3`. Not graded: the analyzer skips `your_questions`, and the report shows them in a "Your questions" section. Without migration 007 the insert is refused and the interview completes as before.

### Design language (theming)
All colours are role tokens defined once in `src/app/globals.css`: canvas, surface, raised, fg, on-fg, accent, info, success, danger, danger-fg, stage, edge, violet. Components use them as Tailwind classes (`bg-raised`, `text-info/70`) and never use hex values. A palette is one CSS block (`[data-theme="glass"]`, `"dark"`, `"light"`), and `NEXT_PUBLIC_THEME` picks it; the default is `glass` (dark glassmorphism: frosted panels over a violet and cyan glow, pill buttons, one glowing cyan main button). Fonts: Geist for text and titles, Geist Mono for numbers and times. Shared components are utilities in the same file (glass, card, page-title, eyebrow, marker, hatch, field, pill, and `btn` with btn-primary/secondary/ghost/success/danger built on it). The top bar is full width so the profile sits at the far right. `/design` (staff only) shows every token and component and can preview a palette.
