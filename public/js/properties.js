import { h, $, toast, readFile } from './util.js';
import { addAsset, alignElements, distributeElements, pageSizes } from './model.js';
import { fontList } from './fonts.js';
import { state, commit, currentPage, selectedElements } from './state.js';
import { actions, startTextEdit, renderCanvas } from './canvasEditor.js';
import { web, webActions, editWebText } from './webEditor.js';
import { openMaskEditor, recognizeElement } from './maskEditor.js';
import { imageToCanvas } from './importImage.js';

const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const button = (label, onclick, attrs = {}) => h('button', { onclick, ...attrs }, label);
const row = (...items) => h('div', { class: 'buttonRow' }, items);
const hexOf = (value) => {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(value || '');
  return m ? '#' + m.slice(1, 4).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('') : '#000000';
};
const choice = (options, value, onchange) => h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, label]) => h('option', { value: v, ...(String(v) === String(value) ? { selected: true } : {}) }, label)));

export async function pickImage(onPick) {
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const canvas = await imageToCanvas(await readFile(file), 2400);
      onPick(canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92), canvas);
    } catch (error) { toast(error.message, 'error'); }
  };
  input.click();
}

export function renderProperties() {
  const panel = $('#rightPanel');
  if (panel.contains(document.activeElement) && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName) && !['range', 'checkbox', 'color', 'file'].includes(document.activeElement.type)) return;
  panel.textContent = '';
  panel.append(...(state.project.type === 'web' ? webProperties() : canvasProperties()).filter(Boolean));
}

function canvasProperties() {
  const page = currentPage();
  const list = selectedElements();
  if (!list.length) return [
    h('h2', {}, '페이지 속성'),
    h('p', { class: 'hint' }, '요소를 누르면 그 요소의 속성이 보입니다. Shift를 누른 채 누르거나 빈 곳을 끌면 여러 개를 고를 수 있어요.'),
    field('배경색', h('input', { type: 'color', value: hexOf(page.bg), onchange: (e) => { page.bg = e.target.value; commit(); } })),
    field('크기', choice([['', `${page.w} × ${page.h}`], ...Object.entries(pageSizes).map(([k, v]) => [k, v.label])], '', (key) => { if (!key) return; page.w = pageSizes[key].w; page.h = pageSizes[key].h; commit(); })),
    field('폭(px)', h('input', { type: 'number', value: page.w, min: 100, max: 4000, onchange: (e) => { page.w = Math.min(4000, Math.max(100, Number(e.target.value) || page.w)); commit(); } })),
    field('높이(px)', h('input', { type: 'number', value: page.h, min: 100, max: 12000, onchange: (e) => { page.h = Math.min(12000, Math.max(100, Number(e.target.value) || page.h)); commit(); } })),
  ];
  const el = list[0];
  const same = (type) => list.every((item) => item.type === type);
  const set = (key, value) => { list.filter((item) => !item.locked).forEach((item) => { item[key] = value; }); commit(); };
  const number = (label, key, { min = -20000, max = 20000, step = 1 } = {}) => field(label, h('input', { type: 'number', min, max, step, value: Math.round(el[key] * 100) / 100, 'data-key': key, disabled: el.locked, onchange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set(key, Math.min(max, Math.max(min, v))); } }));
  const color = (label, key) => field(label, h('div', { class: 'row' },
    h('input', { type: 'color', value: hexOf(el[key]), 'data-key': key, disabled: el.locked, onchange: (e) => set(key, e.target.value) }),
    key === 'fill' ? button('없음', () => set(key, 'transparent'), { disabled: el.locked }) : null));
  const locked = list.every((item) => item.locked);
  const title = list.length > 1 ? `${list.length}개 선택` : el.name || { text: '글자', rect: '사각형', ellipse: '원', line: '선', image: '이미지' }[el.type];
  return [
    h('h2', {}, title),
    el.locked ? h('p', { class: 'notice' }, '잠긴 요소입니다. 잠금을 풀면 수정할 수 있어요.') : null,
    row(button(locked ? '잠금 해제' : '잠금', () => { list.forEach((item) => { item.locked = !locked; }); commit(); }, { id: 'lockButton' }),
      button('숨김', () => { list.forEach((item) => { item.hidden = true; }); state.selection.clear(); commit(); }),
      button('복제', actions.duplicate, { id: 'duplicateButton' }), button('삭제', actions.remove, { class: 'danger', id: 'deleteButton' })),
    h('h3', {}, list.length > 1 ? '정렬 (선택 영역 기준)' : '정렬 (페이지 기준)'),
    row(...[['left', '왼쪽'], ['centerX', '가로 가운데'], ['right', '오른쪽'], ['top', '위'], ['centerY', '세로 가운데'], ['bottom', '아래']].map(([mode, label]) => button(label, () => { alignElements(list.filter((i) => !i.locked), mode, page); commit(); }, { 'data-align': mode }))),
    list.length > 2 ? row(button('가로 간격 맞춤', () => { distributeElements(list.filter((i) => !i.locked), 'x'); commit(); }), button('세로 간격 맞춤', () => { distributeElements(list.filter((i) => !i.locked), 'y'); commit(); })) : null,
    list.length > 1 ? row(button('그룹', actions.group, { id: 'groupButton' }), button('그룹 해제', actions.ungroup)) : null,
    h('h3', {}, '레이어 순서'),
    row(button('맨 앞', () => actions.order('front')), button('앞으로', () => actions.order('forward')), button('뒤로', () => actions.order('backward')), button('맨 뒤', () => actions.order('back'))),
    h('h3', {}, '위치와 크기'),
    list.length === 1 ? number('X', 'x') : null, list.length === 1 ? number('Y', 'y') : null,
    list.length === 1 ? number('폭', 'w', { min: 1 }) : null, list.length === 1 ? number('높이', 'h', { min: 1 }) : null,
    number('회전(°)', 'rot', { min: -360, max: 360 }),
    field('불투명도', h('input', { type: 'range', min: 0, max: 100, value: Math.round(el.opacity * 100), 'data-key': 'opacity', onchange: (e) => set('opacity', Number(e.target.value) / 100) })),
    ...(same('text') ? [
      h('h3', {}, '글자'),
      list.length === 1 ? field('내용', h('textarea', { rows: 3, 'data-key': 'text', disabled: el.locked, onchange: (e) => set('text', e.target.value) }, el.text)) : null,
      list.length === 1 && !el.locked ? row(button('화면에서 직접 고치기', () => startTextEdit(el))) : null,
      field('글꼴', choice(fontList.map((f) => [f.family, f.label]), el.fontFamily, (v) => set('fontFamily', v))),
      number('크기', 'fontSize', { min: 4, max: 800, step: 0.5 }),
      field('굵기', choice([[400, '보통'], [500, '중간'], [700, '굵게'], [800, '아주 굵게']], el.fontWeight, (v) => set('fontWeight', Number(v)))),
      field('정렬', choice([['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽'], ['justify', '양쪽']], el.align, (v) => set('align', v))),
      color('글자색', 'color'), number('자간', 'letterSpacing', { min: -20, max: 100, step: 0.5 }), number('줄간격', 'lineHeight', { min: 0.7, max: 4, step: 0.05 }),
    ] : []),
    h('h3', {}, '모양'),
    same('line') ? null : color('배경색', 'fill'),
    color(same('line') ? '선 색' : '테두리색', 'stroke'),
    number(same('line') ? '선 굵기' : '테두리', 'strokeWidth', { min: 0, max: 200 }),
    same('line') || same('ellipse') ? null : number('모서리', 'radius', { min: 0, max: 2000 }),
    field('그림자', h('input', { type: 'checkbox', ...(el.shadow ? { checked: true } : {}), onchange: (e) => set('shadow', e.target.checked) })),
    ...(list.length === 1 && el.type === 'image' && !el.locked ? [
      h('h3', {}, '이미지'),
      field('맞춤', choice([['cover', '꽉 채우기(잘림)'], ['contain', '전체 보이기'], ['fill', '늘여 맞추기']], el.fit, (v) => set('fit', v))),
      row(button('이미지 교체', () => pickImage((data) => { el.assetId = addAsset(state.project, data); commit(); })),
        button('부분 수정·분리·모자이크', () => openMaskEditor(el), { id: 'maskButton' }),
        button('글자·영역 인식', () => recognizeElement(el).catch((error) => toast(error.message, 'error')))),
    ] : []),
  ];
}

function webProperties() {
  const nodes = web.selected.filter((n) => n.isConnected);
  const header = [h('h2', {}, '웹페이지 편집'), h('p', { class: 'hint' }, '요소를 누르면 선택, 두 번 누르면 글자를 고칩니다. 화면은 그대로 스크롤됩니다. 원본 사이트는 바뀌지 않아요.')];
  if (!nodes.length) return [...header, row(button('숨긴 요소 모두 보이기', webActions.showAll))];
  const node = nodes[0];
  const style = node.ownerDocument.defaultView.getComputedStyle(node);
  const locked = nodes.every((n) => n.hasAttribute('data-miri-lock'));
  const input = (label, property, value, type = 'text') => field(label, h('input', { type, value, 'data-css': property, disabled: locked, onchange: (e) => webActions.style(property, e.target.value) }));
  return [...header,
    h('p', {}, h('b', {}, `<${node.tagName.toLowerCase()}>`), nodes.length > 1 ? ` 외 ${nodes.length - 1}개` : ''),
    row(button('상위 요소', webActions.selectParent), button('글자 수정', () => editWebText(node), { disabled: locked }), button(locked ? '잠금 해제' : '잠금', webActions.lock), button('숨김', webActions.hide), button('복제', webActions.duplicate, { id: 'duplicateButton' }), button('삭제', webActions.remove, { class: 'danger' })),
    h('h3', {}, '순서와 묶음'),
    row(button('앞 항목으로', () => webActions.move(-1)), button('뒤 항목으로', () => webActions.move(1)), button('그룹', webActions.group), button('그룹 해제', webActions.ungroup)),
    row(button('←', () => webActions.nudge(-4, 0)), button('→', () => webActions.nudge(4, 0)), button('↑', () => webActions.nudge(0, -4)), button('↓', () => webActions.nudge(0, 4))),
    h('h3', {}, '글자'),
    field('글꼴', choice([['', '원본'], ...fontList.map((f) => [f.family, f.label])], '', (v) => webActions.style('font-family', v ? `'${v}', sans-serif` : ''))),
    input('크기', 'font-size', style.fontSize),
    field('굵기', choice([['', '원본'], [400, '보통'], [700, '굵게'], [800, '아주 굵게']], '', (v) => webActions.style('font-weight', v))),
    field('정렬', choice([['', '원본'], ['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']], '', (v) => webActions.style('text-align', v))),
    input('글자색', 'color', hexOf(style.color), 'color'), input('자간', 'letter-spacing', style.letterSpacing),
    h('h3', {}, '모양'),
    input('배경색', 'background-color', hexOf(style.backgroundColor), 'color'), input('테두리', 'border', style.borderTopWidth === '0px' ? '' : style.border),
    input('모서리', 'border-radius', style.borderRadius), input('폭', 'width', node.style.width), input('높이', 'height', node.style.height),
    input('안쪽 여백', 'padding', style.padding), input('회전', 'rotate', node.style.rotate), input('불투명도', 'opacity', style.opacity),
    node.tagName === 'IMG' ? row(button('이미지 교체', () => pickImage((data) => webActions.image(data)))) : null,
  ];
}
