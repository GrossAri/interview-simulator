-- "Do you have any questions for me?": after the last main question the interviewer invites the candidate's
-- questions (a turn of kind 'your_questions'), then answers them and closes. The interviewer's answer is
-- saved on that turn (reply_text) so it is spoken from saved data and kept with the interview (D1).
-- Safe to run twice.

alter table public.turns drop constraint if exists turns_kind_check;
alter table public.turns add constraint turns_kind_check
  check (kind in ('question', 'follow_up', 'your_questions'));

alter table public.turns add column if not exists reply_text text check (char_length(reply_text) <= 2000);

alter table public.ai_calls drop constraint if exists ai_calls_step_check;
alter table public.ai_calls add constraint ai_calls_step_check
  check (step in ('question', 'follow_up', 'transcription', 'speech', 'report', 'job_check', 'closing'));
