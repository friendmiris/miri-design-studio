import { h, $, openModal, toast, loadImage, loadScript, makeCanvas, readFile } from './util.js';
import { createProject, createPage, createElement, addAsset } from './model.js';
import { inpaint, crop, copyCanvas, findRegions, textColorOf } from './imageTools.js';

const vendor = (path) => new URL(`../vendor/${path}`, import.meta.url).href;

export async function imageToCanvas(source, maxSide = 2000) {
  const image = await loadImage(source);
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = makeCanvas(image.naturalWidth * scale, image.naturalHeight * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function runOcr(canvas, onProgress = () => {}) {
  await loadScript(vendor('tesseract/tesseract.min.js'));
  const worker = await window.Tesseract.createWorker(['kor', 'eng'], 1, {
    workerPath: vendor('tesseract/worker.min.js'), corePath: vendor('tesseract/core'), langPath: vendor('tesseract/lang'),
    workerBlobURL: false, logger: (m) => m.status === 'recognizing text' && onProgress(m.progress),
  });
  try {
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
    return lines.map((line) => {
      const words = line.words.filter((word) => word.confidence > 30 && /[\p{L}\p{N}]/u.test(word.text));
      if (!words.length) return null;
      const x = Math.min(...words.map((word) => word.bbox.x0)); const y = Math.min(...words.map((word) => word.bbox.y0));
      return {
        type: 'text', text: words.map((word) => word.text).join(' '), x, y,
        w: Math.max(...words.map((word) => word.bbox.x1)) - x, h: Math.max(...words.map((word) => word.bbox.y1)) - y,
        confidence: Math.round(words.reduce((s, word) => s + word.confidence, 0) / words.length), keep: true,
      };
    }).filter((c) => c && c.w > 6 && c.h > 6);
  } finally { await worker.terminate(); }
}

/** 검수한 후보를 요소로 바꾼다. 원본은 숨긴 잠금 레이어로 남긴다. */
export function buildImagePage(project, canvas, candidates) {
  const used = candidates.filter((c) => c.keep);
  const background = inpaint(copyCanvas(canvas), used);
  const full = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  const elements = [
    createElement('image', { ...full, name: '원본 보존', assetId: addAsset(project, canvas.toDataURL('image/png')), hidden: true, locked: true, fit: 'fill' }),
    createElement('image', { ...full, name: '복원한 배경', assetId: addAsset(project, background.toDataURL('image/png')), locked: true, fit: 'fill' }),
  ];
  used.filter((c) => c.type === 'image').forEach((c, i) => {
    elements.push(createElement('image', { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h), name: `이미지 조각 ${i + 1}`, assetId: addAsset(project, crop(canvas, c).toDataURL('image/png')), fit: 'fill' }));
  });
  used.filter((c) => c.type === 'text').forEach((c) => {
    const lines = c.text.split('\n').length;
    const fontSize = Math.max(8, Math.round(c.h / lines * 0.98));
    const measure = makeCanvas(1, 1).getContext('2d'); measure.font = `400 ${fontSize}px Pretendard`;
    const needed = Math.ceil(Math.max(...c.text.split('\n').map((line) => measure.measureText(line).width))) + 6;
    elements.push(createElement('text', {
      name: c.text.slice(0, 16), text: c.text, x: Math.round(c.x), y: Math.round(c.y - fontSize * 0.12),
      w: Math.max(Math.round(c.w) + 6, needed), h: Math.round(fontSize * 1.25 * lines), fontSize, lineHeight: 1.25, color: c.color || textColorOf(canvas, c),
    }));
  });
  return createPage(canvas.width, canvas.height, '#ffffff', elements);
}

/** 후보 검수 창: 삭제·합치기·나누기·직접 그리기 */
export function reviewCandidates(canvas, candidates) {
  return new Promise((resolve) => {
    let list = candidates; const picked = new Set(); let draft = null;
    const view = h('canvas', { class: 'reviewCanvas', 'aria-label': '후보 영역. 끌어서 새 영역을 그립니다.' });
    view.width = canvas.width; view.height = canvas.height;
    const rows = h('div', { class: 'candidateList' });
    const draw = () => {
      const context = view.getContext('2d');
      context.drawImage(canvas, 0, 0);
      const line = Math.max(2, canvas.width / 400);
      list.forEach((c, i) => {
        context.lineWidth = picked.has(c) ? line * 2 : line;
        context.strokeStyle = !c.keep ? '#999' : c.type === 'text' ? '#e8356d' : '#2563eb';
        context.strokeRect(c.x, c.y, c.w, c.h);
        context.fillStyle = context.strokeStyle; context.font = `700 ${line * 7}px sans-serif`;
        context.fillText(String(i + 1), c.x, Math.max(line * 7, c.y - 3));
      });
      if (draft) { context.setLineDash([line * 3, line * 2]); context.strokeStyle = '#111'; context.strokeRect(draft.x, draft.y, draft.w, draft.h); context.setLineDash([]); }
    };
    const render = () => {
      rows.textContent = '';
      list.forEach((c, i) => {
        const input = c.type === 'text' ? h('textarea', { rows: 1, 'aria-label': `후보 ${i + 1} 글자`, oninput: (e) => { c.text = e.target.value; } }, c.text) : h('span', { class: 'muted' }, '이미지 조각');
        rows.append(h('div', { class: 'candidate' },
          h('input', { type: 'checkbox', 'aria-label': `후보 ${i + 1} 선택`, ...(picked.has(c) ? { checked: true } : {}), onchange: (e) => { e.target.checked ? picked.add(c) : picked.delete(c); draw(); } }),
          h('b', {}, String(i + 1)),
          h('select', { 'aria-label': '종류', onchange: (e) => { c.type = e.target.value; c.text ||= ''; render(); } },
            ...[['text', '글자'], ['image', '이미지']].map(([value, label]) => h('option', { value, ...(c.type === value ? { selected: true } : {}) }, label))),
          input,
          c.type === 'text' && c.confidence !== undefined ? h('small', { class: c.confidence < 75 ? 'warn' : 'muted' }, `${c.confidence}%`) : null));
      });
      draw();
    };
    const union = (items) => { const x = Math.min(...items.map((c) => c.x)); const y = Math.min(...items.map((c) => c.y)); return { x, y, w: Math.max(...items.map((c) => c.x + c.w)) - x, h: Math.max(...items.map((c) => c.y + c.h)) - y }; };
    const chosen = () => list.filter((c) => picked.has(c));
    const act = (fn) => () => { if (!picked.size) return toast('먼저 목록에서 후보를 선택해 주세요.'); fn(); picked.clear(); render(); };
    const split = (axis) => act(() => {
      list = list.flatMap((c) => {
        if (!picked.has(c)) return [c];
        const size = axis === 'x' ? 'w' : 'h';
        const words = axis === 'x' ? (c.text || '').split(' ') : (c.text || '').split('\n');
        const half = Math.ceil(words.length / 2); const joiner = axis === 'x' ? ' ' : '\n';
        return [{ ...c, [size]: c[size] / 2, text: words.slice(0, half).join(joiner) }, { ...c, [axis]: c[axis] + c[size] / 2, [size]: c[size] / 2, text: words.slice(half).join(joiner) }];
      });
    });
    const pointOf = (e) => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height }; };
    let start = null;
    view.addEventListener('pointerdown', (e) => { start = pointOf(e); view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', (e) => { if (!start) return; const p = pointOf(e); draft = { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); });
    view.addEventListener('pointerup', () => { if (draft && draft.w > 8 && draft.h > 8) list.push({ ...draft, type: 'image', keep: true, text: '' }); start = null; draft = null; render(); });
    let finished = false;
    const finish = (value) => { if (finished) return; finished = true; modal.close(); resolve(value); };
    const modal = openModal('가져온 이미지 검수', h('div', { class: 'review' },
      h('p', { class: 'notice' }, '원본 레이어가 없는 그림은 100% 복구되지 않습니다. 글자 철자를 꼭 확인하고, 잘못 잡힌 후보는 지워 주세요. 원본은 숨김 레이어로 남습니다.'),
      h('div', { class: 'reviewGrid' }, h('div', { class: 'reviewView' }, view), h('div', {},
        h('div', { class: 'buttonRow' },
          h('button', { onclick: act(() => { list = list.filter((c) => !picked.has(c)); }) }, '삭제'),
          h('button', { onclick: act(() => { const items = chosen(); if (items.length < 2) return toast('두 개 이상 선택해 주세요.'); const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x); const merged = { ...sorted[0], ...union(sorted), text: sorted.map((c) => c.text).filter(Boolean).join('\n') }; list = [...list.filter((c) => !picked.has(c)), merged]; }) }, '합치기'),
          h('button', { onclick: split('x') }, '좌우 나누기'), h('button', { onclick: split('y') }, '상하 나누기')),
        rows)),
      h('div', { class: 'buttonRow end' },
        h('button', { onclick: () => finish([]) }, '분리 없이 원본만 넣기'),
        h('button', { class: 'primary', id: 'applyCandidates', onclick: () => finish(list) }, '이대로 만들기'))), { wide: true, onClose: () => { if (!finished) { finished = true; resolve(null); } } });
    render();
  });
}

export async function importImageFile(file, onReady) {
  const progress = openModal('이미지 분석 중', h('div', {}, h('p', { id: 'ocrStatus' }, '글자를 찾고 있습니다… 처음에는 시간이 더 걸립니다.'), h('progress', { id: 'ocrProgress', max: 1, value: 0 })));
  let canvas; let texts = [];
  try {
    canvas = await imageToCanvas(await readFile(file));
    try { texts = await runOcr(canvas, (value) => { const bar = $('#ocrProgress'); if (bar) bar.value = value; }); }
    catch (error) { toast(`글자 인식을 실행하지 못했습니다: ${error.message || error}. 영역만 찾습니다.`, 'error'); }
  } finally { progress.close(); }
  const regions = findRegions(canvas, texts).map((r) => ({ ...r, type: 'image', keep: true, text: '' }));
  const approved = await reviewCandidates(canvas, [...texts, ...regions]);
  if (!approved) return;
  const project = createProject(file.name.replace(/\.\w+$/, ''), []);
  project.pages = [buildImagePage(project, canvas, approved)];
  onReady(project);
}
