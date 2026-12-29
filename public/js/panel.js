// 오른쪽 속성 칸: 고른 것에 필요한 것만 보여 준다.
import { h, $, toast, readFile, makeCanvas, uid } from './util.js';
import { addAsset, alignElements, createElement, bounds, unionBounds } from './model.js';
import { fontList } from './fonts.js';
import { state, commit, currentPage, selectedElements } from './state.js';
import { actions, startTextEdit, hooks } from './canvasEditor.js';
import { openMaskEditor } from './maskEditor.js';
import { imageToCanvas } from './importAny.js';
import { readPieceText, eraseText, fillHoles } from './decompose.js';
import { renderPageCanvas } from './exporters.js';

const button = (label, onclick, attrs = {}) => h('button', { onclick, ...attrs }, label);
const row = (...items) => h('div', { class: 'buttonRow' }, items);
const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const hexOf = (value) => {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(value || '');
  return m ? '#' + m.slice(1, 4).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('') : '#000000';
};

export function pickImage(onPick) {
  const input = h('input', { type: 'file', accept: 'image/*' });
  input.onchange = async () => {
    if (!input.files[0]) return;
    try { const canvas = await imageToCanvas(await readFile(input.files[0]), 2000); onPick(canvas.toDataURL('image/png'), canvas); }
    catch (error) { toast(error.message, 'error'); }
  };
  input.click();
}

export async function toText(el, control = {}) {
  control.disabled = true; control.textContent = '글자를 읽는 중…';
  toast('글자를 읽는 중…');
  try {
    const source = await imageToCanvas(state.project.assets[el.assetId]);
    const text = await readPieceText(source);
    const data = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
    const sum = [0, 0, 0]; let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2]; n++; }
    const color = n ? hexOf(`rgb(${sum.map((v) => v / n).join(',')})`) : '#222222';
    const lines = Math.max(1, text.split('\n').length);
    const size = Math.round(el.h / lines / 1.15);
    const replacement = createElement('text', { x: el.x, y: el.y, w: Math.max(el.w, size * 4), h: el.h, fontSize: size, lineHeight: 1.15, color, text: text || '글자 입력' });
    const list = currentPage().elements;
    if (!list.includes(el)) return;
    list.splice(list.indexOf(el), 1, replacement);
    state.selection = new Set([replacement.id]);
    commit();
    startTextEdit(replacement);
    if (!text) toast('글자를 읽지 못해 빈 글 상자로 바꿨습니다. 직접 입력해 주세요.');
  } catch (error) { toast(error.message, 'error'); control.disabled = false; control.textContent = '글자로 바꾸기'; }
}

async function mergePicked(list) {
  const page = currentPage();
  const ordered = page.elements.filter((e) => list.includes(e));
  const all = unionBounds(ordered);
  const area = { x: Math.floor(all.x), y: Math.floor(all.y), w: Math.ceil(all.w), h: Math.ceil(all.h) };
  const temp = { w: area.w, h: area.h, bg: 'transparent', elements: ordered.map((e) => ({ ...e, x: e.x - area.x, y: e.y - area.y })) };
  const canvas = await renderPageCanvas(state.project, temp, Math.min(2, 2000 / Math.max(area.w, area.h)));
  const merged = createElement('image', { ...area, name: '합친 그림', fit: 'fill', assetId: addAsset(state.project, canvas.toDataURL('image/png')) });
  const at = page.elements.indexOf(ordered.at(-1));
  page.elements.splice(at + 1, 0, merged);
  page.elements = page.elements.filter((e) => !ordered.includes(e));
  state.selection = new Set([merged.id]);
  commit();
}

const backgroundOf = (page) => page.elements.find((e) => e.name === '배경' && e.type === 'image');
async function backgroundCanvas(back) {
  const canvas = await imageToCanvas(state.project.assets[back.assetId], 4000);
  return { canvas, sx: canvas.width / back.w, sy: canvas.height / back.h };
}

/** 원본 위에 숨어 있던 글자를 떼어낸다: 그 자리를 지우고 고칠 수 있는 글자를 보여 준다. */
export async function activateTexts(targets, edit = false) {
  const page = currentPage();
  const list = targets.filter((e) => e.pending);
  const back = backgroundOf(page);
  if (!list.length || !back) return;
  const boxes = list.map((e) => e.pending);
  list.forEach((e) => { delete e.pending; });
  const { canvas, sx, sy } = await backgroundCanvas(back);
  for (const b of boxes) eraseText(canvas, { x: (b.x - back.x) * sx, y: (b.y - back.y) * sy, w: b.w * sx, h: b.h * sy });
  back.assetId = addAsset(state.project, canvas.toDataURL('image/png'));
  commit();
  if (edit && list.length === 1) startTextEdit(list[0]);
}
hooks.moved = (list) => activateTexts(list);

/** 드래그한 네모 영역을 따로 움직일 수 있는 그림으로 떼어낸다. */
hooks.lift = async (rect) => {
  const page = currentPage();
  const back = backgroundOf(page);
  setLifting(false);
  if (!back || rect.w < 6 || rect.h < 6) return;
  const { canvas, sx, sy } = await backgroundCanvas(back);
  const x = Math.max(0, Math.floor((rect.x - back.x) * sx)); const y = Math.max(0, Math.floor((rect.y - back.y) * sy));
  const w = Math.min(canvas.width - x, Math.ceil(rect.w * sx)); const hh = Math.min(canvas.height - y, Math.ceil(rect.h * sy));
  if (w < 4 || hh < 4) return;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const piece = makeCanvas(w, hh); piece.getContext('2d').drawImage(canvas, x, y, w, hh, 0, 0, w, hh);
  const image = context.getImageData(x, y, w, hh);
  const known = new Uint8Array(w * hh).fill(1);
  // 테두리 2픽셀은 남겨 두고 안쪽을 주변 색으로 메운다.
  for (let j = 2; j < hh - 2; j++) for (let i = 2; i < w - 2; i++) known[j * w + i] = 0;
  fillHoles(image.data, known, w, hh);
  context.putImageData(image, x, y);
  back.assetId = addAsset(state.project, canvas.toDataURL('image/png'));
  const element = createElement('image', { name: '떼어낸 그림', fit: 'fill', x: Math.round(back.x + x / sx), y: Math.round(back.y + y / sy), w: Math.round(w / sx), h: Math.round(hh / sy), assetId: addAsset(state.project, piece.toDataURL('image/png')) });
  // 떼어낸 그림 안에 숨어 있던 글자 상자는 함께 없앤다(그림을 두 번 누르면 글자로 바꿀 수 있다).
  const inside = (b) => b.x + b.w / 2 > element.x && b.x + b.w / 2 < element.x + element.w && b.y + b.h / 2 > element.y && b.y + b.h / 2 < element.y + element.h;
  page.elements = page.elements.filter((e) => !(e.pending && inside(e.pending)));
  page.elements.push(element);
  state.selection = new Set([element.id]);
  commit();
};

export function setLifting(on) {
  state.lifting = on;
  document.body.classList.toggle('lifting', on);
  if (on) toast('떼어낼 부분을 네모나게 드래그하세요.');
}

export function renderPanel() {
  const panel = $('#side');
  if (panel.contains(document.activeElement) && ['TEXTAREA', 'INPUT'].includes(document.activeElement.tagName) && !['color', 'checkbox'].includes(document.activeElement.type)) return;
  panel.textContent = '';
  const page = currentPage();
  const list = selectedElements();
  document.body.classList.toggle('picked', list.length > 0);
  if (!list.length) {
    const back = page.elements.find((e) => e.name === '배경' && e.type === 'image');
    panel.append(...[
      h('h2', {}, '이렇게 고쳐요'),
      h('ul', { class: 'guideList' }, h('li', {}, '눌러서 고르고, 끌어서 옮기기'), h('li', {}, '글자는 두 번 눌러 바로 수정'), h('li', {}, '그림으로 남은 글자도 두 번 누르면 수정'), h('li', {}, '모서리 점을 끌어 크기 조절'), h('li', {}, 'Delete 키로 삭제, Ctrl+Z로 되돌리기'), h('li', {}, '빈 곳을 끌면 여러 개 선택'), h('li', {}, '원본에 붙은 그림은 왼쪽 ✂ 떼기로 드래그')),
      h('h3', {}, '배경'),
      field('배경색', h('input', { type: 'color', value: hexOf(page.bg), onchange: (e) => { page.bg = e.target.value; commit(); } })),
      back ? row(button(back.locked ? '배경 그림 고르기' : '배경 그림 잠그기', () => { back.locked = !back.locked; state.selection = new Set(back.locked ? [] : [back.id]); commit(); }, { id: 'pickBackground' })) : null,
    ].filter(Boolean));
    return;
  }
  const el = list[0];
  const one = list.length === 1;
  const same = (type) => list.every((e) => e.type === type);
  const set = (key, value) => { list.forEach((e) => { e[key] = value; }); commit(); };
  const color = (label, key) => field(label, h('input', { type: 'color', value: hexOf(el[key]), 'data-key': key, onchange: (e) => set(key, e.target.value) }));
  const num = (label, key, min, max, step = 1) => field(label, h('input', { type: 'number', min, max, step, value: Math.round(el[key] * 100) / 100, 'data-key': key, onchange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set(key, Math.min(max, Math.max(min, v))); } }));
  const title = !one ? `${list.length}개 선택` : { text: '글자', image: el.name === '배경' ? '배경 그림' : '그림', rect: '도형', ellipse: '도형', line: '선' }[el.type];
  const body = [h('h2', {}, title)];
  if (list.some((e) => e.pending)) body.push(row(button('이 글자 고치기', () => activateTexts(list, true), { id: 'activateButton', class: 'primary' })));
  if (same('text')) {
    body.push(
      one ? h('textarea', { rows: 3, 'data-key': 'text', 'aria-label': '내용', onchange: (e) => set('text', e.target.value) }, el.text) : null,
      field('글꼴', h('select', { onchange: (e) => set('fontFamily', e.target.value) }, fontList.map((f) => h('option', { value: f.family, ...(f.family === el.fontFamily ? { selected: true } : {}) }, f.label)))),
      num('크기', 'fontSize', 4, 800),
      color('글자색', 'color'),
      row(button('굵게', () => set('fontWeight', el.fontWeight >= 700 ? 400 : 700), { class: el.fontWeight >= 700 ? 'active' : '' }),
        ...[['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']].map(([v, label]) => button(label, () => set('align', v), { class: el.align === v ? 'active' : '' }))),
    );
  } else if (one && el.type === 'image') {
    body.push(
      row(button('그림 바꾸기', () => pickImage((data) => { el.assetId = addAsset(state.project, data); el.fit = 'cover'; commit(); })),
        button('지우개·모자이크', () => openMaskEditor(el), { id: 'maskButton' }),
        el.name === '배경' ? null : button('글자로 바꾸기', (e) => toText(el, e.currentTarget), { id: 'toTextButton' })),
    );
  } else if (same('rect') || same('ellipse')) {
    body.push(color('색', 'fill'), same('rect') ? num('둥글게', 'radius', 0, 2000) : null);
  } else if (same('line')) body.push(color('선 색', 'stroke'), num('굵기', 'strokeWidth', 1, 200));
  body.push(
    h('h3', {}, '배치'),
    list.length > 1 ? row(button('하나로 합치기', () => mergePicked(list).catch((error) => toast(error.message, 'error')), { id: 'mergeButton' }), button('묶기', actions.group), button('풀기', actions.ungroup)) : null,
    row(button('맨 앞으로', () => actions.order('front')), button('맨 뒤로', () => actions.order('back'))),
    row(...[['left', '⇤ 왼쪽'], ['centerX', '가운데'], ['right', '오른쪽 ⇥'], ['top', '위'], ['centerY', '중간'], ['bottom', '아래']].map(([mode, label]) => button(label, () => { alignElements(list, mode, page); commit(); }))),
    row(button('복제', actions.duplicate, { id: 'duplicateButton' }), button('삭제', actions.remove, { class: 'danger', id: 'deleteButton' })),
    h('details', {}, h('summary', {}, '자세히'),
      num('회전(°)', 'rot', -360, 360),
      field('투명도', h('input', { type: 'range', min: 5, max: 100, value: Math.round(el.opacity * 100), onchange: (e) => set('opacity', Number(e.target.value) / 100) })),
      same('text') ? num('자간', 'letterSpacing', -20, 100, 0.5) : null,
      same('text') ? num('줄간격', 'lineHeight', 0.7, 4, 0.05) : null,
      one ? num('X', 'x', -20000, 20000) : null, one ? num('Y', 'y', -20000, 20000) : null,
      one ? num('폭', 'w', 1, 20000) : null, one ? num('높이', 'h', 1, 20000) : null),
  );
  panel.append(...body.filter(Boolean));
}
