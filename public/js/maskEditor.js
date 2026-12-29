import { h, openModal, toast } from './util.js';
import { addAsset, createElement } from './model.js';
import { inpaint, crop, mosaic, copyCanvas } from './imageTools.js';
import { imageToCanvas } from './importAny.js';
import { state, commit, currentPage } from './state.js';

/** 이미지 요소 하나를 직접 고치는 창: 지우기·되살리기·배경 채우기·모자이크·영역 분리 */
export async function openMaskEditor(element) {
  const original = await imageToCanvas(state.project.assets[element.assetId], 2400);
  const work = copyCanvas(original);
  work.className = 'paintCanvas';
  const context = work.getContext('2d', { willReadFrequently: true });
  const undoList = [];
  let mode = 'erase'; let start = null; let region = null; let base = null;
  const size = h('input', { type: 'range', min: 5, max: Math.round(Math.max(work.width, work.height) / 6), value: Math.round(Math.max(work.width, work.height) / 30), 'aria-label': '브러시 크기' });
  const modes = [['erase', '지우기(투명)'], ['restore', '되살리기'], ['mosaic', '모자이크'], ['fill', '상자: 배경 채우기'], ['split', '상자: 분리']];
  const buttons = modes.map(([key, label]) => h('button', { 'data-mode': key, class: key === mode ? 'active' : '', onclick: () => { mode = key; buttons.forEach((b) => b.classList.toggle('active', b.dataset.mode === key)); } }, label));
  const pointOf = (e) => { const r = work.getBoundingClientRect(); return { x: (e.clientX - r.left) * work.width / r.width, y: (e.clientY - r.top) * work.height / r.height }; };
  const snapshot = () => { undoList.push(context.getImageData(0, 0, work.width, work.height)); if (undoList.length > 12) undoList.shift(); };
  const paint = (p) => {
    const radius = Number(size.value);
    if (mode === 'mosaic') return mosaic(work, p.x, p.y, radius, Math.max(10, Math.round(work.width / 80)));
    context.save(); context.beginPath(); context.arc(p.x, p.y, radius, 0, Math.PI * 2); context.clip();
    if (mode === 'erase') context.clearRect(0, 0, work.width, work.height);
    else { context.clearRect(0, 0, work.width, work.height); context.drawImage(original, 0, 0); }
    context.restore();
  };
  work.addEventListener('pointerdown', (e) => { snapshot(); work.setPointerCapture(e.pointerId); start = pointOf(e); if (mode === 'fill' || mode === 'split') base = context.getImageData(0, 0, work.width, work.height); else paint(start); });
  work.addEventListener('pointermove', (e) => {
    if (!start) return;
    const p = pointOf(e);
    if (mode !== 'fill' && mode !== 'split') return paint(p);
    context.putImageData(base, 0, 0);
    region = { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
    context.save(); context.setLineDash([12, 8]); context.lineWidth = Math.max(2, work.width / 300); context.strokeStyle = '#e8356d'; context.strokeRect(region.x, region.y, region.w, region.h); context.restore();
  });
  const pieces = [];
  work.addEventListener('pointerup', () => {
    if (region && start) {
      context.putImageData(base, 0, 0);
      if (region.w > 5 && region.h > 5) {
        if (mode === 'split') pieces.push({ ...region, data: crop(work, region).toDataURL('image/png') });
        inpaint(work, [region]);
        if (mode === 'split') toast('상자 영역을 새 요소로 분리합니다. 적용을 누르면 반영됩니다.');
      }
    }
    start = null; region = null;
  });
  const apply = () => {
    element.assetId = addAsset(state.project, work.toDataURL('image/png'));
    element.locked = element.locked && !pieces.length;
    const sx = element.w / work.width; const sy = element.h / work.height;
    const page = currentPage();
    page.elements.splice(page.elements.indexOf(element) + 1, 0, ...pieces.map((p, i) => createElement('image', { name: `분리한 조각 ${i + 1}`, assetId: addAsset(state.project, p.data), x: Math.round(element.x + p.x * sx), y: Math.round(element.y + p.y * sy), w: Math.round(p.w * sx), h: Math.round(p.h * sy), fit: 'fill' })));
    modal.close(); commit();
  };
  const modal = openModal('이미지 부분 수정', h('div', {},
    h('div', { class: 'buttonRow' }, buttons, size, h('button', { onclick: () => { const last = undoList.pop(); if (last) { context.putImageData(last, 0, 0); if (mode === 'split') pieces.pop(); } } }, '한 단계 되돌리기')),
    work,
    h('p', { class: 'muted' }, '행사 사진을 공개하기 전에는 “모자이크”로 얼굴을 가려 주세요. '),
    h('div', { class: 'buttonRow end' }, h('button', { class: 'primary', onclick: apply }, '적용'))), { wide: true });
}

