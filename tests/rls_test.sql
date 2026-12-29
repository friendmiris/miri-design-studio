\set ON_ERROR_STOP on
insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000002');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into miri_projects (id, name, path) values ('p1', 'A의 작업', 'aaaaaaaa-0000-0000-0000-000000000001/p1/1.json');
insert into storage.objects (bucket_id, name) values ('miri-projects', 'aaaaaaaa-0000-0000-0000-000000000001/p1/1.json');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
do $$
declare n int;
begin
  select count(*) into n from miri_projects; assert n = 0, 'B가 A의 행을 봄';
  select count(*) into n from storage.objects; assert n = 0, 'B가 A의 파일을 봄';
  update miri_projects set name = '탈취'; get diagnostics n = row_count; assert n = 0, 'B가 A의 행을 수정';
  delete from miri_projects; get diagnostics n = row_count; assert n = 0, 'B가 A의 행을 삭제';
  begin insert into miri_projects (id, user_id, name, path) values ('x', 'aaaaaaaa-0000-0000-0000-000000000001', 'x', 'aaaaaaaa-0000-0000-0000-000000000001/x'); assert false, 'B가 A 명의로 삽입'; exception when insufficient_privilege then null; end;
  begin insert into miri_projects (id, name, path) values ('y', 'y', 'aaaaaaaa-0000-0000-0000-000000000001/p1/1.json'); assert false, 'B가 A의 경로를 참조'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name) values ('miri-projects', 'aaaaaaaa-0000-0000-0000-000000000001/evil.json'); assert false, 'B가 A 폴더에 업로드'; exception when insufficient_privilege then null; end;
  raise notice 'RLS 사용자 분리 통과';
end $$;
set role anon; set request.jwt.claim.sub = '';
do $$
declare n int;
begin
  begin select count(*) into n from miri_projects; assert false, '비로그인 접근'; exception when insufficient_privilege then null; end;
  select count(*) into n from storage.objects; assert n = 0, '비로그인이 파일을 봄';
  raise notice 'RLS 비로그인 차단 통과';
end $$;
