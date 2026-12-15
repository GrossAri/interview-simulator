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
| `/team` | Team view, export, summary | team/instructor |

`src/proxy.ts` (Next 16's name for middleware) sends any signed-out request that is not `/` or `/auth/*` to `/` (A1).

## API routes (planned; filled in per feature)
`/auth/callback` (Google OAuth return) · `/api/interviews` (start, cap check) · `/api/turns` (upload answer audio, transcribe, next question) · `/api/tts` · `/api/report` (analyze, retry) · `/api/rating` · `/api/team/export`.

## Tables (planned, D1)
`accounts` · `interviews` · `turns` · `reports` · `report_ratings` · `ai_calls`. Audio in a private Storage bucket `answers/`. Row Level Security: a user reaches only rows and files they own; team/instructor role reads all (P1, P2).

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
