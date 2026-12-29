import { clone, toast } from './util.js';
import { saveProject, keepCopy } from './storage.js';

const listeners = new Set();
export const state = { project: null, pageIndex: 0, selection: new Set(), zoom: 0.6, webWidth: 1280, saveStatus: '저장됨', dirty: false };
export const onChange = (fn) => listeners.add(fn);
export const emit = (reason = 'all') => listeners.forEach((fn) => fn(reason));
export const currentPage = () => state.project.pages[state.pageIndex];
export const selectedElements = () => (currentPage().elements || []).filter((el) => state.selection.has(el.id));

let past = [];
let future = [];
let lastSnapshot = '';
let saveTimer;
let saving = Promise.resolve();
const snapshot = () => JSON.stringify({ pages: state.project.pages, name: state.project.name });

export function openProject(project) {
  state.project = clone(project);
  state.pageIndex = 0;
  state.selection.clear();
  past = []; future = []; lastSnapshot = snapshot();
  state.dirty = false; state.saveStatus = '저장됨';
  localStorage.setItem('miriLastProject', project.id);
  emit('open');
}

/** 변경을 마친 뒤 호출한다. 되돌리기 기록과 자동 저장이 여기서 걸린다. */
export function commit(reason = 'all') {
  const next = snapshot();
  if (next !== lastSnapshot) {
    past.push(lastSnapshot);
    if (past.length > 80) past.shift();
    future = [];
    lastSnapshot = next;
    scheduleSave();
  }
  emit(reason);
}

function applySnapshot(value) {
  const data = JSON.parse(value);
  state.project.pages = data.pages;
  state.project.name = data.name;
  state.pageIndex = Math.min(state.pageIndex, data.pages.length - 1);
  const ids = new Set((currentPage().elements || []).map((el) => el.id));
  state.selection = new Set([...state.selection].filter((id) => ids.has(id)));
  lastSnapshot = value;
  scheduleSave();
  emit('history');
}
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;
export function undo() { if (past.length) { future.push(lastSnapshot); applySnapshot(past.pop()); } }
export function redo() { if (future.length) { past.push(lastSnapshot); applySnapshot(future.pop()); } }

export function scheduleSave() {
  state.dirty = true;
  state.saveStatus = '저장 대기 중…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 500);
  emit('status');
}

export function flushSave() {
  clearTimeout(saveTimer);
  saving = saving.then(async () => {
    if (!state.dirty) return;
    state.dirty = false;
    const target = state.project;
    try {
      const { project, conflict } = await saveProject(target);
      // 저장 중에 다른 작업물을 열었으면 화면 상태는 건드리지 않는다.
      if (state.project === target) {
        Object.assign(state.project, { id: project.id, name: project.name, revision: project.revision, updatedAt: project.updatedAt, cloudRevision: project.cloudRevision });
        localStorage.setItem('miriLastProject', project.id);
        if (conflict) { lastSnapshot = snapshot(); toast('다른 탭에서 먼저 저장되어, 지금 내용은 충돌 사본으로 따로 저장했습니다.', 'error'); }
        state.saveStatus = state.dirty ? '저장 대기 중…' : '이 기기에 저장됨';
      }
    } catch (error) {
      state.dirty = true;
      state.saveStatus = '저장 실패';
      toast(`저장하지 못했습니다: ${error?.message || error}. JSON 백업을 내려받아 주세요.`, 'error');
    }
    emit('status');
  });
  return saving;
}

/** 큰 변경 직전 복구 지점 */
export const checkpoint = (reason) => keepCopy(state.project, reason);
