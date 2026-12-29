import { $, h, toast, openModal, clamp } from './util.js';
import { installFonts } from './fonts.js';
import { createProject, createPage, createElement, addAsset, pageInnerHtml, duplicateElements } from './model.js';
import { state, emit, onChange, commit, currentPage, openProject, undo, redo, canUndo, canRedo, flushSave } from './state.js';
import { listProjects, saveProject, deleteProject } from './storage.js';
import { initCanvasEditor, renderCanvas, renderOverlay, actions, startTextEdit, finishTextEdit } from './canvasEditor.js';
import { renderPanel, pickImage, toText, activateTexts, setLifting } from './panel.js';
import { fromFile, fromUrl } from './importAny.js';
import { runExport } from './exporters.js';

installFonts();
initCanvasEditor();

/* ---------- 첫 화면 ---------- */
async function showHome() {
  finishTextEdit();
  await flushSave();
  $('#home').hidden = false;
  const box = $('#recent'); box.textContent = '';
  const list = (await listProjects().catch(() => [])).filter((p) => p.type !== 'web').slice(0, 12);
  if (!list.length) return;
  box.append(h('h3', {}, '이어서 작업하기'), h('div', { class: 'recentList' }, list.map((p) => h('div', { class: 'recent' },
    h('button', { class: 'open', onclick: () => open(p) }, h('b', {}, p.name), h('small', {}, new Date(p.updatedAt).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }))),
    h('button', { class: 'remove', 'aria-label': `${p.name} 삭제`, onclick: async () => { if (confirm(`“${p.name}” 작업을 삭제할까요?`)) { await deleteProject(p.id); showHome(); } } }, '✕')))));
}
function open(project) { $('#home').hidden = true; openProject(project); }

let busy = false;
async function importWith(task) {
  if (busy) return;
  busy = true;
  const status = h('p', { id: 'busyText' }, '파일을 여는 중…');
  const modal = openModal('요소로 나누는 중', h('div', {}, status, h('div', { class: 'spinner' }), h('p', { class: 'muted' }, '처음에는 1분 가까이 걸릴 수 있어요.')));
  try {
    const project = await task((text) => { status.textContent = text; });
    const notice = project.notice; delete project.notice;
    let saved = project;
    try { saved = (await saveProject(project)).project; } catch { toast('이 브라우저에는 저장할 수 없습니다. 끝나면 꼭 다운로드해 주세요.', 'error'); }
    open(saved);
    if (!notice?.startsWith('장식')) toast(`요소 ${saved.pages.reduce((n, p) => n + p.elements.length, 0)}개로 나눴습니다. 눌러서 고쳐 보세요.`);
    if (notice) toast(notice);
  } catch (error) {
    if (error.status === 401) askCode(error.retry);
    else { console.error(error); toast(error.message || String(error), 'error'); }
  } finally { busy = false; modal.close(); }
}
const upload = (file) => file && importWith((status) => fromFile(file, status));
function importUrl(url) {
  importWith((status) => fromUrl(url, localStorage.getItem('miriCode') || '', status).catch((error) => { error.retry = () => importUrl(url); throw error; }));
}
function askCode(retry) {
  const input = h('input', { type: 'password', id: 'codeInput', 'aria-label': '접속 암호' });
  const modal = openModal('주소 가져오기 암호', h('form', { onsubmit: (e) => { e.preventDefault(); localStorage.setItem('miriCode', input.value); modal.close(); retry(); } },
    h('p', {}, '주소로 가져오기는 암호가 있어야 쓸 수 있어요. 서버에 설정한 암호를 넣어 주세요.'),
    h('p', { class: 'muted' }, '암호가 없다면 화면을 캡처해 이미지로 올려도 똑같이 나눠집니다.'),
    input, h('div', { class: 'buttonRow end' }, h('button', { class: 'primary', type: 'submit' }, '확인'))));
}

$('#dropZone').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = (e) => { upload(e.target.files[0]); e.target.value = ''; };
$('#urlForm').onsubmit = (e) => { e.preventDefault(); const value = $('#urlInput').value.trim(); if (value) importUrl(value); };
$('#blankButton').onclick = async () => {
  const project = createProject('새 작업', []);
  project.pages = [createPage(1080, 1350)];
  open(project);
};
for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  document.body.classList.toggle('dragging', type === 'dragover');
  if (type === 'drop') upload(event.dataTransfer.files[0]);
});
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
window.addEventListener('paste', (event) => {
  if (event.target.closest?.('input,textarea,[contenteditable]')) return;
  const file = [...(event.clipboardData?.files || [])][0];
  if (file) { event.preventDefault(); upload(file); }
});

/* ---------- 편집 화면 ---------- */
function renderPages() {
  const box = $('#pages'); box.textContent = '';
  state.project.pages.forEach((page, i) => {
    const s = 56 / page.h;
    const mini = h('div', { class: 'mini', style: `width:${page.w}px;height:${page.h}px;transform:scale(${s});background:${page.bg}` });
    mini.innerHTML = pageInnerHtml(page, state.project);
    mini.querySelectorAll('.el').forEach((n) => n.classList.remove('el'));
    box.append(h('button', { class: `thumb${i === state.pageIndex ? ' active' : ''}`, style: `width:${Math.min(160, page.w * s)}px`, 'aria-label': `${i + 1}쪽`, onclick: () => goTo(i) }, mini, h('span', {}, String(i + 1))));
  });
  box.append(
    h('button', { class: 'addPage', id: 'addPage', onclick: () => { const p = currentPage(); state.project.pages.splice(state.pageIndex + 1, 0, createPage(p.w, p.h)); state.pageIndex++; state.selection.clear(); commit(); } }, '+ 새 쪽'),
    h('button', { class: 'addPage', onclick: () => { const p = currentPage(); state.project.pages.splice(state.pageIndex + 1, 0, { ...createPage(p.w, p.h, p.bg), elements: duplicateElements(p.elements, 0) }); state.pageIndex++; state.selection.clear(); commit(); } }, '쪽 복제'),
    ...(state.project.pages.length > 1 ? [h('button', { class: 'addPage', onclick: () => { state.project.pages.splice(state.pageIndex, 1); state.pageIndex = Math.max(0, state.pageIndex - 1); state.selection.clear(); commit(); } }, '쪽 삭제')] : []));
}
function goTo(i) { finishTextEdit(); state.pageIndex = i; state.selection.clear(); emit('page'); }

function renderTop() {
  if (document.activeElement !== $('#projectName')) $('#projectName').value = state.project.name;
  $('#saveStatus').textContent = state.saveStatus;
  $('#undoButton').disabled = !canUndo();
  $('#redoButton').disabled = !canRedo();
  $('#zoomLabel').textContent = `${Math.round(state.zoom * 100)}%`;
}
function setZoom(value) { state.zoom = clamp(value, 0.05, 3); renderCanvas(); renderTop(); }
function fitZoom() {
  const area = $('#workArea'); const page = currentPage();
  // 긴 웹페이지는 폭에 맞춘다.
  const byWidth = (area.clientWidth - 40) / page.w;
  setZoom(page.h > page.w * 2.2 ? Math.min(byWidth, 1) : Math.min(byWidth, (area.clientHeight - 40) / page.h, 1.5));
}

onChange((reason) => {
  if (reason === 'status') return renderTop();
  renderTop();
  if (reason === 'selection') renderOverlay(); else { renderCanvas(); renderPages(); }
  if (reason === 'open' || reason === 'page') fitZoom();
  renderPanel();
});

function addElement(element) {
  const page = currentPage(); const area = $('#workArea');
  element.x = Math.round((page.w - element.w) / 2);
  element.y = Math.round(clamp((area.scrollTop + area.clientHeight / 2) / state.zoom - element.h / 2, 0, page.h - element.h));
  page.elements.push(element);
  state.selection = new Set([element.id]);
  commit();
}
const unit = () => currentPage().w / 1080;
$('#addText').onclick = () => addElement(createElement('text', { text: '글자를 입력하세요', fontSize: Math.round(64 * unit()), w: Math.round(640 * unit()), h: Math.round(90 * unit()), align: 'center' }));
$('#addRect').onclick = () => addElement(createElement('rect', { w: Math.round(400 * unit()), h: Math.round(260 * unit()), fill: '#c9bfff', radius: Math.round(24 * unit()) }));
$('#addCircle').onclick = () => addElement(createElement('ellipse', { w: Math.round(300 * unit()), h: Math.round(300 * unit()), fill: '#ffd166' }));
$('#addImage').onclick = () => pickImage((data, canvas) => { const w = Math.round(Math.min(currentPage().w * 0.6, canvas.width)); addElement(createElement('image', { w, h: Math.round(w * canvas.height / canvas.width), assetId: addAsset(state.project, data) })); });

$('#homeButton').onclick = showHome;
$('#undoButton').onclick = undo;
$('#redoButton').onclick = redo;
$('#projectName').onchange = (e) => { state.project.name = e.target.value.trim() || '이름 없는 작업'; commit(); };
$('#zoomOut').onclick = () => setZoom(state.zoom / 1.2);
$('#zoomIn').onclick = () => setZoom(state.zoom * 1.2);
$('#zoomLabel').onclick = fitZoom;
$('#downloadButton').onclick = () => {
  finishTextEdit();
  const choices = [['png', '이미지 (PNG)', '지금 보는 쪽, 고화질'], ['pdf', 'PDF', '모든 쪽'], ['visitorHtml', '웹페이지 (HTML)', '모든 쪽']];
  const modal = openModal('다운로드', h('div', { class: 'stack' }, choices.map(([kind, title, sub]) => h('button', { 'data-export': kind, onclick: async () => {
    modal.close(); toast('파일을 만드는 중입니다…');
    try { await runExport(kind, state.project, state.pageIndex); }
    catch (error) { console.error(error); toast(`만들지 못했습니다: ${error.message || error}`, 'error'); }
  } }, title, h('small', {}, sub)))));
};

window.addEventListener('keydown', (event) => {
  if (!$('#home').hidden || document.querySelector('.overlay')) return;
  if (event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  if (mod && key === 'z') event.shiftKey ? redo() : undo();
  else if (mod && key === 'y') redo();
  else if (mod && key === 'd') actions.duplicate();
  else if (mod && key === 'a') { state.selection = new Set(currentPage().elements.filter((e) => !e.locked && !e.hidden).map((e) => e.id)); emit('selection'); }
  else if (key === 'delete' || key === 'backspace') actions.remove();
  else if (key === 'escape') { state.selection.clear(); emit('selection'); }
  else if (arrows[key]) { const step = event.shiftKey ? 10 : 1; actions.nudge(arrows[key][0] * step, arrows[key][1] * step); }
  else if (key === 'enter' && state.selection.size === 1) { const el = currentPage().elements.find((e) => state.selection.has(e.id)); if (el?.type === 'text') startTextEdit(el); else return; }
  else return;
  event.preventDefault();
});
window.addEventListener('resize', () => { if (state.project && $('#home').hidden) fitZoom(); });
// 글자가 그림 조각으로 남았으면, 두 번 눌러 바로 글 상자로 바꿔 고친다.
let converting = false;
$('#stage').addEventListener('dblclick', async () => {
  const [el, more] = currentPage().elements.filter((e) => state.selection.has(e.id));
  if (el?.pending && !more) { await activateTexts([el], true); return; }
  if (converting || more || el?.type !== 'image' || el.locked) return;
  converting = true;
  try { await toText(el); } finally { converting = false; }
});
$('#liftButton').addEventListener('click', () => {
  if (!currentPage().elements.some((e) => e.name === '배경' && e.type === 'image')) return toast('이 작업은 이미 요소로 나뉘어 있어요. 눌러서 옮기세요.');
  setLifting(!state.lifting);
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.lifting) setLifting(false); });
window.addEventListener('beforeunload', (event) => { if (state.dirty) { flushSave(); event.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });

showHome().then(() => { document.body.dataset.ready = 'true'; });
