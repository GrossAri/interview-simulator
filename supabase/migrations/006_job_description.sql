-- Job description (extra, not in the v1 spec): the candidate may paste a job posting on Setup; the interviewer
-- uses it as context. An AI check ("job_check" in the AI call log) confirms the text is a job description.
-- Run once in Supabase > SQL Editor, after 005. Safe to run again. Until it is run, Setup still works without
-- a job description (pasting one shows an error asking for this migration).
alter table public.interviews add column if not exists job_description text
  check (job_description is null or char_length(job_description) <= 8000);

alter table public.ai_calls drop constraint if exists ai_calls_step_check;
alter table public.ai_calls add constraint ai_calls_step_check
  check (step in ('question', 'follow_up', 'transcription', 'speech', 'report', 'job_check'));
