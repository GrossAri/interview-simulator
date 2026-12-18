-- F3.3: I4, "the interviewer starts speaking within 5 seconds of Done answering".
-- turns.response_ms = ms from the user's Done answering on the turn before to the moment this turn's spoken
-- question started playing, measured in the browser. Null for question 1 and when it was not measured.
-- Run once in Supabase > SQL Editor, after 003_audio_storage.sql. Safe to run again.
-- Writes stay server-only (service role); the existing select grants and RLS on turns cover the new column.

alter table public.turns
  add column if not exists response_ms int check (response_ms >= 0);
