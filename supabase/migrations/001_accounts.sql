-- F1: Account record (spec D1, A4, A5). Run once in Supabase > SQL Editor.
-- Rows are written only by the server (service role key). Users can only read their own row,
-- so nobody can change their own role or notice date from the browser.

create table if not exists public.accounts (
  id                 uuid primary key references auth.users (id) on delete cascade,
  email              text not null,
  name               text,
  -- Copy of the role worked out from TEAM_EMAILS / INSTRUCTOR_EMAILS on each request (A6).
  role               text not null default 'user' check (role in ('user', 'team', 'instructor')),
  first_sign_in_at   timestamptz not null default now(),
  notice_accepted_at timestamptz
);

alter table public.accounts enable row level security;

drop policy if exists "read own row" on public.accounts;
create policy "read own row" on public.accounts
  for select
  to authenticated
  using (id = auth.uid());

-- No insert/update/delete policies on purpose: with RLS on, those are denied for users.
