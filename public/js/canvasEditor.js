import { $, h, uid, clamp } from './util.js';
import { pageInnerHtml, bounds, unionBounds, duplicateElements } from './model.js';
import { state, emit, commit, currentPage, selectedElements } from './state.js';

export const hooks = { lift: null, moved: null };
let stage; let surface; let overlay; let scroller; let drag = null; let editing = null;

export function initCanvasEditor() {
  scroller = $('#workArea'); stage = $('#stage'); surface = $('#surface'); overlay = $('#overlay');
  // 페이지 바깥 여백에서 끌기 시작해도 영역 선택이 되도록 작업 영역 전체에서 받는다.
  scroller.addEventListener('pointerdown', (event) => {
    if (!state.project) return;
    if (event.target === scroller && (event.offsetX > scroller.clientWidth || event.offsetY > scroller.clientHeight)) return;
    onPointerDown(event);
  });
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  stage.addEventListener('dblclick', (event) => {
    const el = elementAt(event);
    if (el?.type === 'text' && !el.locked && !el.pending) startTextEdit(el);
  });
}

export function renderCanvas() {
  if (!state.project || state.project.type !== 'canvas' || editing) return;
  const page = currentPage();
  stage.style.width = `${page.w * state.zoom}px`;
  stage.style.height = `${page.h * state.zoom}px`;
  surface.style.cssText = `width:${page.w}px;height:${page.h}px;background:${page.bg};transform:scale(${state.zoom});`;
  overlay.style.cssText = surface.style.cssText;
  overlay.style.background = 'transparent';
  surface.innerHTML = pageInnerHtml(page, state.project);
  renderOverlay();
}

export function renderOverlay(guides = []) {
  overlay.textContent = '';
  const list = selectedElements().filter((el) => !el.hidden);
  const line = 1.5 / state.zoom;
  const box = (el, extra = '') => h('div', { class: `selBox ${extra}`, style: `left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rot || 0}deg);border-width:${line}px` });
  list.forEach((el) => overlay.append(box(el, el.locked ? 'lockedBox' : '')));
  const movable = list.filter((el) => !el.locked);
  const size = (window.matchMedia('(pointer: coarse)').matches ? 22 : 11) / state.zoom;
  const handle = (name, x, y) => h('div', { class: `handle handle-${name}`, 'data-handle': name, style: `left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;border-width:${line}px` });
  if (list.length === 1 && movable.length === 1) {
    const el = list[0];
    const frame = box(el, 'handleFrame');
    for (const [name, fx, fy] of [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]]) frame.append(handle(name, el.w * fx, el.h * fy));
    frame.append(handle('rotate', el.w / 2, -30 / state.zoom));
    overlay.append(frame);
  } else if (movable.length > 1) {
    const all = unionBounds(movable);
    const frame = h('div', { class: 'selBox groupBox handleFrame', style: `left:${all.x}px;top:${all.y}px;width:${all.w}px;height:${all.h}px;border-width:${line}px` });
    frame.append(handle('scale', all.w, all.h));
    overlay.append(frame);
  }
  for (const guide of guides) overlay.append(h('div', { class: 'guide', style: guide.axis === 'x' ? `left:${guide.at}px;top:0;width:${line}px;height:100%` : `top:${guide.at}px;left:0;height:${line}px;width:100%` }));
}

function pointOf(event) {
  const rect = surface.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / state.zoom, y: (event.clientY - rect.top) / state.zoom };
}
function elementAt(event) {
  const node = document.elementsFromPoint(event.clientX, event.clientY).find((n) => n.classList?.contains('el') && surface.contains(n));
  return node ? currentPage().elements.find((el) => el.id === node.dataset.id && !el.locked) : null;
}
export function selectElement(el, additive = false) {
  const ids = el.groupId ? currentPage().elements.filter((o) => o.groupId === el.groupId).map((o) => o.id) : [el.id];
  if (!additive) state.selection = new Set(ids);
  else if (ids.every((id) => state.selection.has(id))) ids.forEach((id) => state.selection.delete(id));
  else ids.forEach((id) => state.selection.add(id));
}

function onPointerDown(event) {
  if (editing) { if (event.target.closest('.textEditing')) return; finishTextEdit(); }
  if (event.button !== 0) return;
  // 속성 칸에 남은 포커스를 거둬야 패널이 새 선택을 보여 준다.
  if (document.activeElement?.matches?.('input,textarea,select')) document.activeElement.blur();
  const point = pointOf(event);
  if (state.lifting) { drag = { mode: 'lift', start: point }; event.preventDefault(); return; }
  const handleName = event.target.dataset?.handle;
  const movable = () => selectedElements().filter((el) => !el.locked && !el.hidden);
  if (handleName) {
    const list = movable();
    drag = { mode: handleName === 'rotate' ? 'rotate' : handleName === 'scale' ? 'scale' : 'resize', handle: handleName, start: point, origin: list.map((el) => ({ el, ...el })), area: unionBounds(list) };
  } else {
    const el = elementAt(event);
    if (el) {
      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      if (additive) selectElement(el, true);
      else if (!state.selection.has(el.id)) selectElement(el);
      drag = { mode: 'move', start: point, origin: movable().map((item) => ({ el: item, ...item })) };
    } else {
      if (!event.shiftKey) state.selection.clear();
      // 터치에서는 빈 곳을 끌면 화면 스크롤이 되어야 한다.
      drag = event.pointerType === 'touch' ? null : { mode: 'marquee', start: point, base: new Set(state.selection) };
    }
    emit('selection');
  }
  if (drag) event.preventDefault();
}

function snap(moving, dx, dy) {
  const page = currentPage();
  const area = unionBounds(moving.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })));
  const others = page.elements.filter((el) => !el.hidden && !moving.some((o) => o.el === el)).map(bounds);
  const limit = 6 / state.zoom;
  const guides = [];
  const fit = (axis, size) => {
    const targets = [0, page[size] / 2, page[size], ...others.flatMap((b) => [b[axis], b[axis] + b[size] / 2, b[axis] + b[size]])];
    let best = null;
    for (const own of [area[axis], area[axis] + area[size] / 2, area[axis] + area[size]]) for (const target of targets) {
      const diff = target - own;
      if (Math.abs(diff) <= limit && (!best || Math.abs(diff) < Math.abs(best.diff))) best = { diff, target };
    }
    if (best) guides.push({ axis, at: best.target });
    return best?.diff || 0;
  };
  return { dx: dx + fit('x', 'w'), dy: dy + fit('y', 'h'), guides };
}

function onPointerMove(event) {
  if (!drag) return;
  const point = pointOf(event);
  let dx = point.x - drag.start.x; let dy = point.y - drag.start.y;
  if (!drag.moved && Math.hypot(dx, dy) * state.zoom < 3) return;
  drag.moved = true;
  if (drag.mode === 'lift') {
    drag.rect = { x: Math.min(point.x, drag.start.x), y: Math.min(point.y, drag.start.y), w: Math.abs(dx), h: Math.abs(dy) };
    renderOverlay();
    overlay.append(h('div', { class: 'marquee', style: `left:${drag.rect.x}px;top:${drag.rect.y}px;width:${drag.rect.w}px;height:${drag.rect.h}px;border-width:${2 / state.zoom}px` }));
    return;
  }
  let guides = [];
  if (drag.mode === 'marquee') {
    const rect = { x: Math.min(point.x, drag.start.x), y: Math.min(point.y, drag.start.y), w: Math.abs(dx), h: Math.abs(dy) };
    state.selection = new Set(drag.base);
    for (const el of currentPage().elements) {
      const b = bounds(el);
      if (!el.locked && !el.hidden && b.x >= rect.x && b.x + b.w <= rect.x + rect.w && b.y >= rect.y && b.y + b.h <= rect.y + rect.h) state.selection.add(el.id);
    }
    renderOverlay();
    overlay.append(h('div', { class: 'marquee', style: `left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px;border-width:${1 / state.zoom}px` }));
    return;
  }
  if (!drag.origin.length) return;
  if (drag.mode === 'move') {
    if (event.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    if (!event.altKey) ({ dx, dy, guides } = snap(drag.origin, dx, dy));
    drag.origin.forEach((o) => { o.el.x = Math.round(o.x + dx); o.el.y = Math.round(o.y + dy); });
  } else if (drag.mode === 'rotate') {
    const o = drag.origin[0];
    let angle = Math.atan2(point.y - (o.y + o.h / 2), point.x - (o.x + o.w / 2)) * 180 / Math.PI + 90;
    if (event.shiftKey) angle = Math.round(angle / 15) * 15;
    o.el.rot = Math.round(((angle % 360) + 360) % 360);
  } else if (drag.mode === 'scale') {
    const ratio = clamp(Math.max((drag.area.w + dx) / drag.area.w, (drag.area.h + dy) / drag.area.h), 0.05, 20);
    drag.origin.forEach((o) => {
      Object.assign(o.el, { x: drag.area.x + (o.x - drag.area.x) * ratio, y: drag.area.y + (o.y - drag.area.y) * ratio, w: o.w * ratio, h: o.h * ratio });
      if (o.el.type === 'text') { o.el.fontSize = Math.max(6, o.fontSize * ratio); o.el.letterSpacing = o.letterSpacing * ratio; }
    });
  } else resize(drag, dx, dy, event.shiftKey);
  surface.innerHTML = pageInnerHtml(currentPage(), state.project);
  renderOverlay(guides);
}

/** 회전된 요소도 반대쪽 모서리가 고정되도록 로컬 좌표에서 계산한다. */
function resize({ origin: [o], handle }, dx, dy, keepRatio) {
  const rad = (o.rot || 0) * Math.PI / 180; const cos = Math.cos(rad); const sin = Math.sin(rad);
  const localX = dx * cos + dy * sin; const localY = -dx * sin + dy * cos;
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  let w = Math.max(8, o.w + sx * localX); let hh = Math.max(8, o.h + sy * localY);
  if (keepRatio || (o.type === 'image' && sx && sy)) {
    const ratio = sx && (!sy || Math.abs(w / o.w - 1) > Math.abs(hh / o.h - 1)) ? w / o.w : hh / o.h;
    w = o.w * ratio; hh = o.h * ratio;
  }
  const shiftX = sx * (w - o.w) / 2; const shiftY = sy * (hh - o.h) / 2;
  const cx = o.x + o.w / 2 + shiftX * cos - shiftY * sin; const cy = o.y + o.h / 2 + shiftX * sin + shiftY * cos;
  Object.assign(o.el, { x: Math.round(cx - w / 2), y: Math.round(cy - hh / 2), w: Math.round(w), h: Math.round(hh) });
}

function onPointerUp() {
  if (!drag) return;
  const { moved, mode, rect, origin } = drag;
  drag = null;
  if (mode === 'lift') { renderOverlay(); if (rect) hooks.lift?.(rect); return; }
  if (moved) { commit('canvas'); if (mode !== 'marquee') hooks.moved?.(origin.map((o) => o.el)); } else renderOverlay();
}

export function startTextEdit(el) {
  selectElement({ ...el, groupId: null });
  renderCanvas(); overlay.textContent = '';
  const node = surface.querySelector(`[data-id="${el.id}"] .textContent`);
  if (!node) return;
  editing = { el, node };
  emit('selection');
  node.contentEditable = 'plaintext-only';
  if (node.contentEditable !== 'plaintext-only') node.contentEditable = 'true';
  node.classList.add('textEditing');
  node.style.height = 'auto'; node.style.minHeight = `${el.h}px`; node.style.userSelect = 'text';
  node.focus();
  getSelection().selectAllChildren(node);
  node.addEventListener('paste', (event) => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain')); });
  node.addEventListener('blur', finishTextEdit, { once: true });
  node.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Escape') node.blur(); });
}
export function finishTextEdit() {
  if (!editing) return;
  const { el, node } = editing;
  editing = null;
  el.text = node.innerText.replace(/\r/g, '').replace(/\n$/, '');
  el.h = Math.max(el.h, Math.ceil(node.scrollHeight));
  renderCanvas();
  commit('canvas');
}

export function addElement(element) {
  const page = currentPage();
  element.x = Math.round((page.w - element.w) / 2); element.y = Math.round((page.h - element.h) / 2);
  page.elements.push(element);
  state.selection = new Set([element.id]);
  commit();
}

export const actions = {
  duplicate() {
    const list = selectedElements();
    if (!list.length) return;
    const copies = duplicateElements(list);
    currentPage().elements.push(...copies);
    state.selection = new Set(copies.map((c) => c.id));
    commit();
  },
  remove() {
    const page = currentPage();
    page.elements = page.elements.filter((el) => !state.selection.has(el.id) || el.locked);
    state.selection.clear();
    commit();
  },
  group() {
    const list = selectedElements();
    if (list.length < 2) return;
    const groupId = uid('group');
    list.forEach((el) => { el.groupId = groupId; });
    commit();
  },
  ungroup() { selectedElements().forEach((el) => { el.groupId = null; }); commit(); },
  order(mode) {
    const page = currentPage();
    const picked = page.elements.filter((el) => state.selection.has(el.id));
    if (!picked.length) return;
    if (mode === 'front' || mode === 'back') {
      const rest = page.elements.filter((el) => !state.selection.has(el.id));
      page.elements = mode === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    } else {
      const list = page.elements;
      const step = mode === 'forward' ? 1 : -1;
      const indexes = list.map((_, i) => i).filter((i) => state.selection.has(list[i].id));
      if (step === 1) indexes.reverse();
      for (const i of indexes) {
        const j = i + step;
        if (list[j] && !state.selection.has(list[j].id)) [list[i], list[j]] = [list[j], list[i]];
      }
    }
    commit();
  },
  nudge(dx, dy) { selectedElements().filter((el) => !el.locked).forEach((el) => { el.x += dx; el.y += dy; }); commit(); },
};
