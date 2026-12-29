import { h, openModal, toast, loadScript } from './util.js';
import { validateProject } from './model.js';
import { state, emit, flushSave, onChange } from './state.js';
import { saveProject, keepCopy, getProject } from './storage.js';
import { pushProject, listCloud, pullProject } from './cloud.js';

export const cloudState = { configured: false, client: null, user: null, token: '', message: '로컬 전용', busy: false };
let syncTimer;
const setStatus = (message) => { cloudState.message = message; emit('status'); };

export async function initCloud() {
  let config;
  try { const response = await fetch('/api/config'); config = response.ok ? await response.json() : null; } catch { config = null; }
  if (!config?.supabaseUrl || !config?.supabaseKey) return;
  await loadScript(new URL('../vendor/supabase.js', import.meta.url).href);
  cloudState.configured = true;
  cloudState.client = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);
  cloudState.client.auth.onAuthStateChange((_event, session) => {
    cloudState.user = session?.user || null;
    cloudState.token = session?.access_token || '';
    setStatus(session ? '로그인됨 · 동기화 전' : '로그아웃 · 로컬 전용');
    setTimeout(() => emit('panel'), 0);
  });
  onChange((reason) => { if (reason === 'status' && state.saveStatus === '이 기기에 저장됨') scheduleSync(); });
  window.addEventListener('offline', () => setStatus('오프라인 · 이 기기에만 저장'));
  window.addEventListener('online', scheduleSync);
  setStatus('로그인 전 · 로컬 전용');
}

let lastSynced = '';
function scheduleSync() {
  if (!cloudState.user) return;
  const key = `${state.project.id}:${state.project.revision}`;
  if (key === lastSynced) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(false), 3000);
}

export async function signIn(email, password, isSignUp = false) {
  if (!email || password.length < 8) return toast('이메일과 8자 이상의 비밀번호를 입력해 주세요.');
  const { data, error } = await cloudState.client.auth[isSignUp ? 'signUp' : 'signInWithPassword']({ email, password });
  if (error) return toast(`로그인에 실패했습니다: ${error.message}`, 'error');
  if (isSignUp && !data.session) toast('확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요.');
}
export const signOut = () => cloudState.client.auth.signOut();

export async function syncNow(manual) {
  if (!cloudState.user || cloudState.busy) return;
  if (!navigator.onLine) return setStatus('오프라인 · 이 기기에만 저장');
  cloudState.busy = true;
  await flushSave();
  const project = state.project;
  setStatus('클라우드 동기화 중…');
  try {
    const result = await pushProject(cloudState.client, cloudState.user.id, project);
    if (result.status === 'conflict') {
      await keepCopy(project, '동기화 충돌');
      setStatus('동기화 충돌 · 덮어쓰지 않음');
      toast('다른 기기의 새 버전이 있습니다. 덮어쓰지 않았습니다. “클라우드 목록”에서 받거나 지금 내용을 새 작업물로 올리세요.', 'error');
    } else {
      // 로컬 기록에도 클라우드 판 번호를 남긴다.
      project.cloudRevision = result.revision;
      const local = await getProject(project.id);
      if (local) { const saved = await saveProject({ ...local, cloudRevision: result.revision }); if (state.project === project && !saved.conflict) project.revision = saved.project.revision; }
      lastSynced = `${project.id}:${project.revision}`;
      setStatus('클라우드 동기화됨');
      if (manual) toast('동기화했습니다.');
    }
  } catch (error) {
    setStatus('동기화 실패 · 이 기기에는 저장됨');
    if (manual) toast(`동기화 실패: ${error.message}`, 'error');
  } finally { cloudState.busy = false; }
}

export async function showCloudList(createAndOpen, switchTo) {
  let rows;
  try { rows = await listCloud(cloudState.client); } catch (error) { return toast(`목록을 불러오지 못했습니다: ${error.message}`, 'error'); }
  const modal = openModal('클라우드 작업물', h('div', { class: 'stack' }, rows.length ? rows.map((row) => h('div', { class: 'row' },
    h('span', { class: 'name' }, `${row.name} · 판 ${row.revision} · ${new Date(row.updated_at).toLocaleString('ko-KR')}`),
    h('button', { onclick: async () => {
      try {
        const remote = await pullProject(cloudState.client, row);
        const clean = validateProject(remote);
        const local = await getProject(row.id);
        if (local) await keepCopy(local, '클라우드에서 받기 전');
        const merged = { ...clean, id: row.id, revision: local?.revision || 0, cloudRevision: row.revision };
        const { project } = await saveProject(merged);
        await switchTo(project);
        modal.close();
      } catch (error) { toast(`받지 못했습니다: ${error.message}`, 'error'); }
    } }, '이 기기로 받기'))) : h('p', { class: 'muted' }, '클라우드에 저장된 작업물이 없습니다.')), { wide: true });
}
