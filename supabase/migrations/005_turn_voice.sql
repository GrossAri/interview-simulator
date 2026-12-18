-- Voice analysis (extra, not in the v1 spec): a small summary of pitch and loudness per answer, measured in
-- the browser while the user answers (src/lib/voice.ts). Run once in Supabase > SQL Editor, after 004.
-- Safe to run again. Until it is run, the app keeps working and simply shows no voice analysis.
alter table public.turns add column if not exists voice jsonb;
