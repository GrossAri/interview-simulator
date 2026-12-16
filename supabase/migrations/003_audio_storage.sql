-- F2: private audio storage for answers (spec D1, P1, P2). Run once in Supabase > SQL Editor,
-- after 002_interviews.sql. Safe to run again.
--
-- * Bucket "answers" is private: no public URLs. Playback uses short-lived signed URLs only.
-- * Object path: <owner_id>/<interview_id>/<turn_id>.<ext>
-- * Uploads are server-only (service role key), so there are no insert/update/delete policies.
-- * The server makes signed URLs with the user's own Supabase session, so the select policies below
--   decide whether a link can be made: the owner (while the interview is not deleted) or staff.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'answers',
  'answers',
  false,
  26214400,  -- 25 MB, the speech-to-text upload limit
  array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg']  -- Chrome/Edge webm, Safari mp4
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "answers: owner reads own audio" on storage.objects;
create policy "answers: owner reads own audio" on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'answers'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.interviews i
      where i.id::text = (storage.foldername(name))[2]
        and i.owner_id = auth.uid()
        and i.deleted_by_user_at is null
    )
  );

drop policy if exists "answers: staff read all audio" on storage.objects;
create policy "answers: staff read all audio" on storage.objects
  for select
  to authenticated
  using (bucket_id = 'answers' and public.is_staff());
