import { uid, clone } from './util.js';

const dbName = 'miriStudio';
let dbPromise;
function openDb() {
  dbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
      request.result.createObjectStore('copies', { keyPath: 'copyId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}
const done = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
async function store(name, mode = 'readonly') { return (await openDb()).transaction(name, mode).objectStore(name); }

export const listProjects = async () => (await done((await store('projects')).getAll())).sort((a, b) => b.updatedAt - a.updatedAt);
export const getProject = async (id) => done((await store('projects')).get(id));
export const listCopies = async () => (await done((await store('copies')).getAll())).sort((a, b) => b.savedAt - a.savedAt);

/** 지우거나 덮어쓰기 전에 남기는 별도 사본 */
export async function keepCopy(project, reason) {
  const copies = await store('copies', 'readwrite');
  await done(copies.put({ copyId: uid('copy'), reason, savedAt: Date.now(), project: clone(project) }));
  const all = await listCopies();
  const stale = all.filter((c) => c.project.id === project.id && c.reason === reason).slice(20);
  if (stale.length) { const s = await store('copies', 'readwrite'); stale.forEach((c) => s.delete(c.copyId)); }
}

/**
 * 읽기와 쓰기를 한 트랜잭션에서 처리한다. 다른 탭이 먼저 저장했다면
 * 그쪽 내용은 그대로 두고 지금 내용을 새 id 의 '충돌 사본'으로 저장한다.
 */
export async function saveProject(project) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite');
    const projects = tx.objectStore('projects');
    let result;
    const get = projects.get(project.id);
    get.onsuccess = () => {
      const stored = get.result;
      const conflict = Boolean(stored && stored.revision !== project.revision);
      const saved = { ...project, revision: (conflict ? 0 : project.revision) + 1, updatedAt: Date.now() };
      if (conflict) Object.assign(saved, { id: uid('prj'), name: `${project.name} (충돌 사본)`, cloudRevision: 0 });
      projects.put(saved);
      result = { project: saved, conflict };
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('저장 공간에 쓸 수 없습니다.'));
  });
}

export async function deleteProject(id) {
  const project = await getProject(id);
  if (!project) return;
  await keepCopy(project, '삭제 전');
  await done((await store('projects', 'readwrite')).delete(id));
}

export async function restoreCopy(copyId) {
  const copy = await done((await store('copies')).get(copyId));
  if (!copy) throw new Error('사본을 찾을 수 없습니다.');
  const project = { ...copy.project, id: uid('prj'), name: `${copy.project.name} (복원)`, revision: 0, cloudRevision: 0 };
  return (await saveProject(project)).project;
}
