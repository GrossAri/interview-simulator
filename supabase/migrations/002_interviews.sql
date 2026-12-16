-- F2: Interview, Turn, Report, Report rating and AI call log (spec D1, D2; groundwork for H3, P1, T1).
-- Run once in Supabase > SQL Editor, after 001_accounts.sql. Safe to run again.
--
-- Rules for every table below:
-- * Reads go through Row Level Security. A user reads their own rows only while the interview is not
--   deleted by them (H3, P1). Team and Instructor ("staff") read everything, deleted ones included (T1).
-- * Writes are server-only, with the service role key (src/lib/supabase/admin.ts), like accounts in F1.
--   There are no insert/update/delete policies or grants for anon/authenticated on purpose, so nobody
--   can change a status, a measure, the deleted flag or a rating from the browser.
-- * Grants and RLS are written out here; we do not rely on Supabase's project defaults.
-- * Nothing is erased. Foreign keys use the default "on delete restrict" (no cascades). So once a user
--   has interviews, deleting that user in Supabase > Authentication fails. That is on purpose.

-- ---------------------------------------------------------------------------------------------------
-- Staff check, used by the policies. Reads accounts.role, the copy that getAccount() (src/lib/auth.ts)
-- re-syncs from TEAM_EMAILS / INSTRUCTOR_EMAILS on every request (A5, A6).
-- security definer so it can read accounts without going through accounts' own RLS.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.accounts
    where id = auth.uid() and role in ('team', 'instructor')
  );
$$;

-- Postgres lets everyone (PUBLIC) run a new function by default; only signed-in users may.
revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- accounts (from F1): explicit grants, and staff may read every account (Team view shows owners).
revoke all on table public.accounts from anon, authenticated;
grant select on table public.accounts to authenticated;
grant select, insert, update, delete on table public.accounts to service_role;

drop policy if exists "staff read all accounts" on public.accounts;
create policy "staff read all accounts" on public.accounts
  for select
  to authenticated
  using (public.is_staff());

-- ---------------------------------------------------------------------------------------------------
-- Interview: owner, target role, length, start and end time, status, whether the user deleted it.
create table if not exists public.interviews (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references public.accounts (id),
  target_role        text,                                         -- S2, optional
  length             text not null check (length in ('short', 'standard')),  -- S3: 3 or 5 questions
  -- in_progress while running; ended_early covers End interview and connection lost (I7, Failure cases).
  status             text not null default 'in_progress'
                     check (status in ('in_progress', 'completed', 'ended_early', 'failed')),
  started_at         timestamptz not null default now(),
  ended_at           timestamptz,
  deleted_by_user_at timestamptz                                   -- null = not deleted (H3)
);

-- History (newest first) and the daily cap both read by owner and start time.
create index if not exists interviews_owner_started_idx
  on public.interviews (owner_id, started_at desc);

-- ---------------------------------------------------------------------------------------------------
-- Turn: question or follow-up text, its order, the answer transcript, audio, time to start, answer length.
create table if not exists public.turns (
  id               uuid primary key default gen_random_uuid(),
  interview_id     uuid not null references public.interviews (id),
  position         int not null check (position >= 1),            -- order within the interview
  kind             text not null check (kind in ('question', 'follow_up')),
  question_text    text not null,
  transcript       text,                                          -- saved transcript from server STT
  words            jsonb,                                         -- STT word timestamps (D2 reruns)
  audio_path       text,                                          -- object path in the "answers" bucket
  recording_ms     int check (recording_ms >= 0),                 -- browser recording duration
  time_to_start_ms int check (time_to_start_ms >= 0),             -- first word's start (decision a)
  answer_length_ms int check (answer_length_ms >= 0),             -- recording_ms - time_to_start_ms
  created_at       timestamptz not null default now(),
  answered_at      timestamptz,
  unique (interview_id, position)                                 -- also the index for interview_id
);

-- ---------------------------------------------------------------------------------------------------
-- Report: per-answer notes, the four measures, the top 3 fixes.
-- A failed analysis writes no row (the failure is in ai_calls.error). Several rows per interview are
-- allowed (Retry, reruns with a new prompt); the newest is the one shown.
create table if not exists public.reports (
  id             uuid primary key default gen_random_uuid(),
  interview_id   uuid not null references public.interviews (id),
  -- One entry per answered turn: turn_id, note, quote, measures (filler count and per minute,
  -- answer length, rambling + quote, time to start) and flags (F2, F3).
  answer_notes   jsonb not null,
  -- Exactly 3 fixes, each pointing to a turn (F4).
  top_fixes      jsonb not null
                 check (jsonb_typeof(top_fixes) = 'array' and jsonb_array_length(top_fixes) = 3),
  prompt_version text not null,                                   -- D2: compare old and new reports
  model          text not null,
  created_at     timestamptz not null default now()
);

create index if not exists reports_interview_idx on public.reports (interview_id);

-- ---------------------------------------------------------------------------------------------------
-- Report rating: score from 1 to 5, comment (F5). One rating per report; a new one replaces it.
create table if not exists public.report_ratings (
  id         uuid primary key default gen_random_uuid(),
  report_id  uuid not null unique references public.reports (id),
  rater_id   uuid not null references public.accounts (id),
  score      smallint not null check (score between 1 and 5),
  comment    text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------------
-- AI call log: step, prompt version, model, input, output, response time, cost, any error (D2).
-- Every AI call writes a row, including failed ones. "speech" is text-to-speech (interviewer voice).
create table if not exists public.ai_calls (
  id             uuid primary key default gen_random_uuid(),
  interview_id   uuid references public.interviews (id),
  turn_id        uuid references public.turns (id),
  step           text not null
                 check (step in ('question', 'follow_up', 'transcription', 'speech', 'report')),
  prompt_version text,                                            -- null when no prompt file is used
  model          text not null,
  input          jsonb,
  output         jsonb,
  response_ms    int check (response_ms >= 0),
  cost_usd       numeric(10, 6) check (cost_usd >= 0),
  error          text,                                            -- null = succeeded
  created_at     timestamptz not null default now()
);

-- Team view and the cost-per-interview summary (T1, T3) read by interview.
create index if not exists ai_calls_interview_idx on public.ai_calls (interview_id);

-- ---------------------------------------------------------------------------------------------------
-- Grants: users may only select (and RLS limits which rows); the server writes with the service role.
revoke all on table public.interviews, public.turns, public.reports, public.report_ratings, public.ai_calls
  from anon, authenticated;
grant select on table public.interviews, public.turns, public.reports, public.report_ratings, public.ai_calls
  to authenticated;
grant select, insert, update, delete
  on table public.interviews, public.turns, public.reports, public.report_ratings, public.ai_calls
  to service_role;

alter table public.interviews     enable row level security;
alter table public.turns          enable row level security;
alter table public.reports        enable row level security;
alter table public.report_ratings enable row level security;
alter table public.ai_calls       enable row level security;

-- ---------------------------------------------------------------------------------------------------
-- Policies (select only).

drop policy if exists "read own or staff" on public.interviews;
create policy "read own or staff" on public.interviews
  for select
  to authenticated
  using (
    (owner_id = auth.uid() and deleted_by_user_at is null)
    or public.is_staff()
  );

drop policy if exists "read own or staff" on public.turns;
create policy "read own or staff" on public.turns
  for select
  to authenticated
  using (
    exists (
      select 1 from public.interviews i
      where i.id = turns.interview_id
        and i.owner_id = auth.uid()
        and i.deleted_by_user_at is null
    )
    or public.is_staff()
  );

drop policy if exists "read own or staff" on public.reports;
create policy "read own or staff" on public.reports
  for select
  to authenticated
  using (
    exists (
      select 1 from public.interviews i
      where i.id = reports.interview_id
        and i.owner_id = auth.uid()
        and i.deleted_by_user_at is null
    )
    or public.is_staff()
  );

drop policy if exists "read own or staff" on public.report_ratings;
create policy "read own or staff" on public.report_ratings
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.reports r
      join public.interviews i on i.id = r.interview_id
      where r.id = report_ratings.report_id
        and i.owner_id = auth.uid()
        and i.deleted_by_user_at is null
    )
    or public.is_staff()
  );

-- Users never need the AI call log; only staff read it (T1).
drop policy if exists "staff read" on public.ai_calls;
create policy "staff read" on public.ai_calls
  for select
  to authenticated
  using (public.is_staff());
