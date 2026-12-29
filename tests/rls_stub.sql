-- 로컬 PostgreSQL 에서 RLS 를 시험하기 위한 최소 대역. Supabase 에서는 실행하지 마세요.
create role anon; create role authenticated;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id serial primary key, bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
alter table storage.objects enable row level security;
grant usage on schema auth, storage to authenticated, anon;
grant select, insert, update, delete on storage.objects to authenticated, anon;
grant usage on sequence storage.objects_id_seq to authenticated, anon;
