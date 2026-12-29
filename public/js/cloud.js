/** Supabase 동기화. 권한은 서버의 RLS 가 판정하며, 여기의 user_id 는 편의값일 뿐이다. */
import { pruneAssets } from './model.js';

const table = 'miri_projects';
const bucket = 'miri-projects';
const fail = (error) => { if (error) throw new Error(error.message || String(error)); };
const pathOf = (userId, id, revision) => `${userId}/${id}/${revision}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.json`;

/**
 * 반환: {status:'synced', revision} 또는 {status:'conflict'}
 * 파일은 판마다 새 경로에 올려 이전 판을 덮어쓰지 않는다.
 */
export async function pushProject(client, userId, project) {
  const { data: row, error } = await client.from(table).select('revision').eq('id', project.id).maybeSingle();
  fail(error);
  if (row && row.revision !== project.cloudRevision) return { status: 'conflict' };
  const revision = (row?.revision || 0) + 1;
  const path = pathOf(userId, project.id, revision);
  fail((await client.storage.from(bucket).upload(path, new Blob([JSON.stringify({ ...pruneAssets(project), cloudRevision: revision })], { type: 'application/json' }), { upsert: false, contentType: 'application/json' })).error);
  const record = { name: project.name, revision, path, updated_at: new Date().toISOString() };
  if (!row) {
    const inserted = await client.from(table).insert({ id: project.id, user_id: userId, ...record });
    if (inserted.error?.code === '23505') return { status: 'conflict' };
    fail(inserted.error);
  } else {
    const updated = await client.from(table).update(record).eq('id', project.id).eq('revision', row.revision).select('id');
    fail(updated.error);
    if (!updated.data?.length) return { status: 'conflict' };
  }
  return { status: 'synced', revision };
}

export async function listCloud(client) {
  const { data, error } = await client.from(table).select('id,name,revision,path,updated_at').order('updated_at', { ascending: false });
  fail(error);
  return data || [];
}

export async function pullProject(client, row) {
  const { data, error } = await client.storage.from(bucket).download(row.path);
  fail(error);
  return { ...JSON.parse(await data.text()), id: row.id, cloudRevision: row.revision };
}
