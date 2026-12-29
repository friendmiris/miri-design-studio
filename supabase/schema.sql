-- Supabase 대시보드 > SQL Editor 에서 한 번 실행합니다.
create table if not exists public.miri_projects (
  id text not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 200),
  revision integer not null default 1 check (revision > 0),
  path text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.miri_projects enable row level security;
revoke all on public.miri_projects from anon;
grant select, insert, update, delete on public.miri_projects to authenticated;

drop policy if exists "miriOwnRows" on public.miri_projects;
create policy "miriOwnRows" on public.miri_projects for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and path like (select auth.uid())::text || '/%');

insert into storage.buckets (id, name, public, file_size_limit)
values ('miri-projects', 'miri-projects', false, 52428800)
on conflict (id) do update set public = false;

-- 자기 폴더({user_id}/...)의 파일만 읽고 만들 수 있다. 덮어쓰기(update) 정책은 두지 않는다.
drop policy if exists "miriReadOwn" on storage.objects;
create policy "miriReadOwn" on storage.objects for select to authenticated
  using (bucket_id = 'miri-projects' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "miriInsertOwn" on storage.objects;
create policy "miriInsertOwn" on storage.objects for insert to authenticated
  with check (bucket_id = 'miri-projects' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "miriDeleteOwn" on storage.objects;
create policy "miriDeleteOwn" on storage.objects for delete to authenticated
  using (bucket_id = 'miri-projects' and (storage.foldername(name))[1] = (select auth.uid())::text);
