-- RLS check for migrations 002 and 003 (P1, H3, T1). Paste into Supabase > SQL Editor and Run.
-- Everything happens inside begin ... rollback, so nothing is kept.
-- Pass: "Success. No rows returned".  Fail: an error that names the check that failed.
-- Run it after 002_interviews.sql and 003_audio_storage.sql.

begin;

do $$
declare
  user_a constant uuid := '00000000-0000-4000-8000-0000000000a1';
  user_b constant uuid := '00000000-0000-4000-8000-0000000000b1';
  staff  constant uuid := '00000000-0000-4000-8000-0000000000c1';
  int_a  constant uuid := '00000000-0000-4000-8000-0000000001a1';
  int_b  constant uuid := '00000000-0000-4000-8000-0000000001b1';
  rep_a  constant uuid := '00000000-0000-4000-8000-0000000002a1';
  n int;
begin
  -- Setup, as the SQL Editor's own role (bypasses RLS): three fake users and some data.
  insert into auth.users (id, email) values
    (user_a, 'rls-a@example.test'), (user_b, 'rls-b@example.test'), (staff, 'rls-staff@example.test');
  insert into public.accounts (id, email, role) values
    (user_a, 'rls-a@example.test', 'user'),
    (user_b, 'rls-b@example.test', 'user'),
    (staff,  'rls-staff@example.test', 'team');
  insert into public.interviews (id, owner_id, length) values
    (int_a, user_a, 'short'), (int_b, user_b, 'short');
  insert into public.turns (interview_id, position, kind, question_text) values
    (int_a, 1, 'question', 'Tell me about a time...'),
    (int_b, 1, 'question', 'Tell me about a time...');
  insert into public.reports (id, interview_id, answer_notes, top_fixes, prompt_version, model) values
    (rep_a, int_a, '[]', '["fix 1", "fix 2", "fix 3"]', 'analyzer.v0-test', 'test-model');
  insert into public.report_ratings (report_id, rater_id, score) values (rep_a, user_a, 4);
  insert into public.ai_calls (interview_id, step, model) values (int_a, 'question', 'test-model');

  -- 1. User A sees only A's rows.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.interviews;      if n <> 1 then raise exception 'Check 1a failed: user A sees % interviews, expected 1', n; end if;
  select count(*) into n from public.interviews where id = int_b;
                                                      if n <> 0 then raise exception 'Check 1b failed: user A can read user B''s interview'; end if;
  select count(*) into n from public.turns;           if n <> 1 then raise exception 'Check 1c failed: user A sees % turns, expected 1', n; end if;
  select count(*) into n from public.reports;         if n <> 1 then raise exception 'Check 1d failed: user A sees % reports, expected 1', n; end if;
  select count(*) into n from public.report_ratings;  if n <> 1 then raise exception 'Check 1e failed: user A sees % ratings, expected 1', n; end if;
  select count(*) into n from public.accounts;        if n <> 1 then raise exception 'Check 1f failed: user A sees % accounts, expected 1', n; end if;

  -- 2. A plain user never sees the AI call log.
  select count(*) into n from public.ai_calls;        if n <> 0 then raise exception 'Check 2 failed: user A sees % ai_calls, expected 0', n; end if;

  -- 3. A user cannot write, even to their own rows.
  begin
    insert into public.interviews (owner_id, length) values (user_a, 'short');
    raise exception 'Check 3a failed: user A could insert an interview';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.interviews set status = 'completed' where id = int_a;
    raise exception 'Check 3b failed: user A could update an interview';
  exception when insufficient_privilege then null;
  end;

  -- 4. User B sees nothing of A's.
  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.interviews where id = int_a;
                                                      if n <> 0 then raise exception 'Check 4a failed: user B can read user A''s interview'; end if;
  select count(*) into n from public.reports;         if n <> 0 then raise exception 'Check 4b failed: user B sees A''s report'; end if;

  -- 5. Staff see both users' interviews, the AI call log and all accounts.
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
  select count(*) into n from public.interviews where id in (int_a, int_b);
                                                      if n <> 2 then raise exception 'Check 5a failed: staff see % of 2 interviews', n; end if;
  select count(*) into n from public.ai_calls where interview_id = int_a;
                                                      if n <> 1 then raise exception 'Check 5b failed: staff cannot read ai_calls'; end if;
  select count(*) into n from public.accounts where id in (user_a, user_b, staff);
                                                      if n <> 3 then raise exception 'Check 5c failed: staff see % of 3 accounts', n; end if;

  -- 6. User A deletes their interview: gone for A, still there for staff (H3, T1).
  reset role;
  update public.interviews set deleted_by_user_at = now() where id = int_a;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.interviews;      if n <> 0 then raise exception 'Check 6a failed: deleted interview still visible to its owner'; end if;
  select count(*) into n from public.turns;           if n <> 0 then raise exception 'Check 6b failed: deleted interview''s turns still visible to its owner'; end if;
  select count(*) into n from public.reports;         if n <> 0 then raise exception 'Check 6c failed: deleted interview''s report still visible to its owner'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
  select count(*) into n from public.interviews where id = int_a and deleted_by_user_at is not null;
                                                      if n <> 1 then raise exception 'Check 6d failed: staff cannot see the deleted interview'; end if;

  -- 7. Signed-out visitors (anon) can read nothing and cannot call is_staff().
  set local role anon;
  begin
    perform 1 from public.interviews;
    raise exception 'Check 7a failed: anon can select interviews';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.is_staff();
    raise exception 'Check 7b failed: anon can run is_staff()';
  exception when insufficient_privilege then null;
  end;

  reset role;
end
$$;

rollback;
