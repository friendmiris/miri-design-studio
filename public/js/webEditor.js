import { $ } from './util.js';
import { state, emit, commit, currentPage } from './state.js';
import { sanitizeHtml, serializeDocument } from './sanitize.js';

export const web = { selected: [], frame: null };
let loadedKey = '';
const editorStyle = '[data-miri-sel]{outline:3px solid #6c4dff!important;outline-offset:2px}[data-miri-hidden]{display:none!important}[contenteditable]{cursor:text}*{cursor:default}';
const getDocument = () => web.frame?.contentDocument;
const pageKey = () => `${state.project.id}:${currentPage().id}`;

export function renderWeb(force = false) {
  if (state.project?.type !== 'web') { loadedKey = ''; return; }
  web.frame = $('#webFrame');
  const page = currentPage();
  const wrap = $('#webWrap');
  web.frame.style.width = `${state.webWidth}px`;
  const scale = Math.min(1, ($('#workArea').clientWidth - 40) / state.webWidth);
  const height = Math.max(420, $('#workArea').clientHeight - 40);
  web.frame.style.height = `${height / scale}px`;
  web.frame.style.transform = `scale(${scale})`;
  wrap.style.width = `${state.webWidth * scale}px`;
  wrap.style.height = `${height}px`;
  if (!force && loadedKey === pageKey() && web.html === page.html) return;
  const scroll = loadedKey === pageKey() ? web.frame.contentWindow?.scrollY || 0 : 0;
  loadedKey = pageKey(); web.html = page.html; web.selected = [];
  web.frame.onload = () => {
    const doc = getDocument();
    const style = doc.createElement('style'); style.id = 'miriEditorStyle'; style.textContent = editorStyle;
    doc.head.append(style);
    doc.addEventListener('click', onClick, true);
    doc.addEventListener('dblclick', onDoubleClick, true);
    doc.addEventListener('submit', (e) => e.preventDefault(), true);
    doc.addEventListener('keydown', (e) => {
      if (doc.activeElement?.isContentEditable) { if (e.key === 'Escape') doc.activeElement.blur(); return; }
      // 편집 화면 안에서 누른 단축키도 바깥과 똑같이 동작하게 넘긴다.
      const forwarded = new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, cancelable: true });
      if (!window.dispatchEvent(forwarded)) e.preventDefault();
    });
    web.frame.contentWindow.scrollTo(0, scroll);
    emit('selection');
  };
  // 저장돼 있던 HTML 도 표시 직전에 다시 정제한다.
  web.frame.srcdoc = sanitizeHtml(page.html);
}

export function persistWeb() {
  const doc = getDocument();
  if (!doc) return;
  currentPage().html = serializeDocument(doc);
  web.html = currentPage().html;
  commit('web');
}

function onClick(event) {
  const target = event.target;
  if (target.closest('[contenteditable="true"]')) return;
  event.preventDefault(); event.stopPropagation();
  let node = target.nodeType === 1 ? target : target.parentElement;
  if (!node || node === getDocument().documentElement) node = getDocument().body;
  if (node.closest('[data-miri-lock]') && !event.altKey) node = node.closest('[data-miri-lock]');
  const group = node.closest('[data-miri-group]');
  const nodes = group ? [...getDocument().querySelectorAll(`[data-miri-group="${group.dataset.miriGroup}"]`)] : [node];
  if (event.shiftKey || event.ctrlKey || event.metaKey) {
    web.selected = web.selected.includes(nodes[0]) ? web.selected.filter((n) => !nodes.includes(n)) : [...web.selected, ...nodes];
  } else web.selected = nodes;
  markSelection();
}
export function selectWeb(nodes) { web.selected = nodes; markSelection(); }
function markSelection() {
  getDocument().querySelectorAll('[data-miri-sel]').forEach((n) => n.removeAttribute('data-miri-sel'));
  web.selected.forEach((n) => n.setAttribute('data-miri-sel', ''));
  emit('selection');
}

function onDoubleClick(event) {
  const node = event.target;
  if (node.closest('[data-miri-lock]') || ['IMG', 'BODY', 'HTML'].includes(node.tagName)) return;
  event.preventDefault();
  editWebText(node);
}
export function editWebText(node) {
  if (!node || node.getAttribute('contenteditable') === 'true') return;
  node.setAttribute('contenteditable', 'true');
  node.focus();
  node.addEventListener('paste', (e) => { e.preventDefault(); getDocument().execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
  node.addEventListener('blur', () => { node.removeAttribute('contenteditable'); persistWeb(); }, { once: true });
}

const editable = () => web.selected.filter((n) => !n.hasAttribute('data-miri-lock') && !['BODY', 'HTML'].includes(n.tagName));

export const webActions = {
  style(property, value) { web.selected.filter((n) => !n.hasAttribute('data-miri-lock')).forEach((n) => n.style.setProperty(property, value, value ? 'important' : '')); persistWeb(); },
  duplicate() {
    const copies = editable().map((n) => { const copy = n.cloneNode(true); copy.removeAttribute('id'); copy.removeAttribute('data-miri-group'); n.after(copy); return copy; });
    selectWeb(copies); persistWeb();
  },
  remove() { editable().forEach((n) => n.remove()); selectWeb([]); persistWeb(); },
  move(step) {
    editable().forEach((n) => {
      const sibling = step < 0 ? n.previousElementSibling : n.nextElementSibling;
      if (sibling) step < 0 ? sibling.before(n) : sibling.after(n);
    });
    persistWeb();
  },
  group() { const id = `g${Date.now().toString(36)}`; editable().forEach((n) => n.setAttribute('data-miri-group', id)); persistWeb(); },
  ungroup() { web.selected.forEach((n) => n.removeAttribute('data-miri-group')); persistWeb(); },
  lock() { const unlock = web.selected.every((n) => n.hasAttribute('data-miri-lock')); web.selected.forEach((n) => n.toggleAttribute('data-miri-lock', !unlock)); persistWeb(); emit('selection'); },
  hide() { editable().forEach((n) => n.setAttribute('data-miri-hidden', '')); selectWeb([]); persistWeb(); },
  showAll() { getDocument().querySelectorAll('[data-miri-hidden]').forEach((n) => n.removeAttribute('data-miri-hidden')); persistWeb(); },
  nudge(dx, dy) {
    editable().forEach((n) => {
      if (getDocument().defaultView.getComputedStyle(n).position === 'static') n.style.position = 'relative';
      n.style.left = `${(parseFloat(n.style.left) || 0) + dx}px`; n.style.top = `${(parseFloat(n.style.top) || 0) + dy}px`;
    });
    persistWeb();
  },
  image(src) { web.selected.filter((n) => n.tagName === 'IMG').forEach((n) => { n.removeAttribute('srcset'); n.src = src; }); persistWeb(); },
  selectParent() { const parent = web.selected[0]?.parentElement; if (parent && parent.tagName !== 'HTML') selectWeb([parent]); },
  insert(html) {
    const doc = getDocument(); const holder = doc.createElement('div'); holder.innerHTML = html;
    const node = holder.firstElementChild;
    const anchor = editable()[0];
    anchor ? anchor.after(node) : doc.body.append(node);
    selectWeb([node]); persistWeb(); node.scrollIntoView({ block: 'center' });
  },
};
