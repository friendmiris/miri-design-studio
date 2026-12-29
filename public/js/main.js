import { $, $$, h, openModal, toast, clamp } from './util.js';
import { installFonts } from './fonts.js';
import { state, emit, onChange, commit, currentPage, openProject, undo, redo, canUndo, canRedo, flushSave } from './state.js';
import { listProjects, saveProject } from './storage.js';
import { projectFromTemplate } from './templates.js';
import { initCanvasEditor, renderCanvas, renderOverlay, actions, startTextEdit, finishTextEdit } from './canvasEditor.js';
import { renderWeb, web, webActions, selectWeb } from './webEditor.js';
import { renderProperties } from './properties.js';
import { renderPanel, goToPage, ui } from './panels.js';
import { runExport } from './exporters.js';
import { initCloud, cloudState, syncNow } from './cloudPanel.js';

installFonts();
initCanvasEditor();

function renderChrome() {
  const isWeb = state.project.type === 'web';
  if (document.activeElement !== $('#projectName')) $('#projectName').value = state.project.name;
  $('#saveStatus').textContent = navigator.onLine ? state.saveStatus : `${state.saveStatus} · 오프라인`;
  $('#cloudStatus').textContent = cloudState.message;
  $('#undoButton').disabled = !canUndo();
  $('#redoButton').disabled = !canRedo();
  $('#pageLabel').textContent = `${state.pageIndex + 1} / ${state.project.pages.length}`;
  $('#prevPage').disabled = state.pageIndex === 0;
  $('#nextPage').disabled = state.pageIndex === state.project.pages.length - 1;
  $('#zoomBox').hidden = isWeb;
  $('#widthBox').hidden = !isWeb;
  $('#stage').hidden = isWeb;
  $('#webWrap').hidden = !isWeb;
  $('#zoomRange').value = Math.round(state.zoom * 100);
  $('#zoomLabel').textContent = `${Math.round(state.zoom * 100)}%`;
  $$('#widthBox button').forEach((b) => b.classList.toggle('active', Number(b.dataset.width) === state.webWidth));
}

function setZoom(value) { state.zoom = clamp(value, 0.1, 2); renderCanvas(); renderChrome(); }
function fitZoom() {
  if (state.project.type === 'web') return renderWeb(true);
  const area = $('#workArea'); const page = currentPage();
  setZoom(Math.min((area.clientWidth - 48) / page.w, (area.clientHeight - 48) / page.h, 1.2));
}

onChange((reason) => {
  if (reason === 'status') return renderChrome();
  renderChrome();
  if (state.project.type === 'web') { if (reason !== 'selection') renderWeb(); } else { web.selected = []; reason === 'selection' ? renderOverlay() : renderCanvas(); }
  if (reason === 'open') fitZoom();
  renderProperties();
  if (!(ui.tab === 'website' && (reason === 'selection' || reason === 'web'))) renderPanel();
});

$('#undoButton').onclick = undo;
$('#redoButton').onclick = redo;
$('#saveButton').onclick = async () => {
  document.activeElement?.blur(); finishTextEdit();
  state.dirty = true; await flushSave();
  if (state.saveStatus === '이 기기에 저장됨') toast('이 기기에 저장했습니다.');
  syncNow(false);
};
$('#cloudStatus').onclick = () => { ui.tab = 'projects'; document.body.classList.add('showLeft'); renderPanel(); };
$('#projectName').onchange = (e) => { state.project.name = e.target.value.trim() || '이름 없는 작업물'; commit(); };

const exportChoices = [
  ['png', 'PNG 이미지 (고해상도)', '지금 쪽 · 3배 해상도'],
  ['pdf', '인쇄용 PDF', '모든 쪽 · 그림으로 저장되어 글자 선택 불가'],
  ['editHtml', '편집 가능한 HTML', '다시 가져와 고치는 원본. 숨긴 레이어도 포함'],
  ['visitorHtml', '방문자용 정적 HTML', '숨긴 요소·편집 정보 제외'],
  ['zip', '여러 쪽 웹사이트 ZIP', 'index.html, 쪽별 파일, 에셋, 배포 안내'],
  ['json', '프로젝트 JSON 백업', '모든 내용 복원용. 공개하지 마세요'],
];
$('#exportButton').onclick = () => {
  finishTextEdit();
  const modal = openModal('내보내기', h('div', { class: 'stack' }, exportChoices.map(([kind, title, sub]) => h('button', { 'data-export': kind, onclick: async () => {
    modal.close(); toast('파일을 만드는 중입니다…');
    try { await runExport(kind, state.project, state.pageIndex, state.webWidth); }
    catch (error) { console.error(error); toast(`내보내지 못했습니다: ${error.message || error}`, 'error'); }
  } }, title, h('small', {}, sub)))));
};

$('#prevPage').onclick = () => goToPage(state.pageIndex - 1);
$('#nextPage').onclick = () => goToPage(state.pageIndex + 1);
$('#zoomOut').onclick = () => setZoom(state.zoom - 0.1);
$('#zoomIn').onclick = () => setZoom(state.zoom + 0.1);
$('#zoomRange').oninput = (e) => setZoom(e.target.value / 100);
$('#zoomFit').onclick = fitZoom;
$$('#widthBox button').forEach((b) => { b.onclick = () => { state.webWidth = Number(b.dataset.width); renderWeb(true); renderChrome(); }; });
$('#toggleLeft').onclick = () => { document.body.classList.toggle('showLeft'); document.body.classList.remove('showRight'); };
$('#toggleRight').onclick = () => { document.body.classList.toggle('showRight'); document.body.classList.remove('showLeft'); };
window.addEventListener('resize', () => { if (state.project?.type === 'web') renderWeb(true); });

window.addEventListener('keydown', (event) => {
  if (event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),.modal')) return;
  if (document.querySelector('.overlay')) return; // 창이 열려 있으면 뒤의 요소를 지우지 않는다.
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const isWeb = state.project.type === 'web';
  const act = isWeb ? webActions : actions;
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  if (mod && key === 'z') event.shiftKey ? redo() : undo();
  else if (mod && key === 'y') redo();
  else if (mod && key === 's') $('#saveButton').click();
  else if (mod && key === 'd') act.duplicate();
  else if (mod && key === 'g') event.shiftKey ? act.ungroup() : act.group();
  else if (mod && key === 'a' && !isWeb) { state.selection = new Set(currentPage().elements.filter((e) => !e.locked && !e.hidden).map((e) => e.id)); emit('selection'); }
  else if (key === 'delete' || key === 'backspace') act.remove();
  else if (key === 'escape') { if (isWeb) selectWeb([]); else { state.selection.clear(); emit('selection'); } }
  else if (arrows[key]) { const step = event.shiftKey ? 10 : 1; act.nudge(arrows[key][0] * step, arrows[key][1] * step); }
  else if (key === 'enter' && !isWeb && state.selection.size === 1) { const el = currentPage().elements.find((e) => state.selection.has(e.id)); if (el?.type === 'text' && !el.locked) startTextEdit(el); }
  else return;
  event.preventDefault();
});
window.addEventListener('beforeunload', (event) => { if (state.dirty) { flushSave(); event.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
window.addEventListener('online', renderChrome);
window.addEventListener('offline', renderChrome);

async function start() {
  try {
    const list = await listProjects();
    const last = list.find((p) => p.id === localStorage.getItem('miriLastProject')) || list[0];
    openProject(last || (await saveProject(projectFromTemplate('findId'))).project);
  } catch (error) {
    openProject(projectFromTemplate('findId'));
    state.saveStatus = '저장 불가 (브라우저 저장소 사용 안 됨)';
    emit('status');
    toast('브라우저 저장소를 열 수 없습니다. 작업 후 반드시 JSON 백업을 받아 주세요.', 'error');
  }
  await initCloud();
  document.body.dataset.ready = 'true';
}
start();
