import { uid, escapeHtml, clone } from './util.js';

export const pageSizes = {
  a4: { label: 'A4 세로 (인쇄)', w: 794, h: 1123 },
  card: { label: '카드뉴스 4:5', w: 1080, h: 1350 },
  square: { label: '정사각 1:1', w: 1080, h: 1080 },
  story: { label: '스토리 9:16', w: 1080, h: 1920 },
  wide: { label: '가로 16:9', w: 1280, h: 720 },
};

export const elementDefaults = {
  x: 100, y: 100, w: 240, h: 160, rot: 0, opacity: 1, locked: false, hidden: false, groupId: null,
  fill: '#e9e4ff', stroke: '#222222', strokeWidth: 0, radius: 0, shadow: false,
};
export const textDefaults = {
  fill: 'transparent', color: '#1d1b2f', fontFamily: 'Pretendard', fontSize: 40, fontWeight: 400,
  align: 'left', lineHeight: 1.35, letterSpacing: 0, text: '글자를 입력하세요', w: 420, h: 60,
};

export function createElement(type, props = {}) {
  const typed = type === 'text' ? textDefaults : type === 'image' ? { fill: 'transparent', fit: 'cover' } : {};
  return { ...elementDefaults, ...typed, ...props, id: uid('el'), type };
}
export const createPage = (w = 794, h = 1123, bg = '#ffffff', elements = []) => ({ id: uid('page'), name: '', w, h, bg, elements });

export function createProject(name, pages = [createPage()], type = 'canvas') {
  const now = Date.now();
  return { schema: 1, id: uid('prj'), name, type, createdAt: now, updatedAt: now, revision: 0, cloudRevision: 0, assets: {}, pages, deployments: [] };
}

export function addAsset(project, dataUrl) {
  const found = Object.entries(project.assets).find(([, value]) => value === dataUrl);
  if (found) return found[0];
  const id = uid('asset');
  project.assets[id] = dataUrl;
  return id;
}

export const safeColor = (value, fallback = 'transparent') => /^(#[0-9a-f]{3,8}|rgba?\([\d.,%\s]+\)|transparent|[a-z]{3,20}|linear-gradient\([#\w\s.,%()-]+\))$/i.test(value || '') && !/url|expression/i.test(value) ? value : fallback;
const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

export function boxStyle(el) {
  return `position:absolute;box-sizing:border-box;left:${num(el.x)}px;top:${num(el.y)}px;width:${num(el.w)}px;height:${num(el.h)}px;`
    + `transform:rotate(${num(el.rot)}deg);opacity:${num(el.opacity, 1)};${el.hidden ? 'display:none;' : ''}`;
}

/** 편집 화면, PNG, 정적 HTML 이 모두 이 함수 하나를 써서 결과가 같게 나온다. */
export function elementHtml(el, assetUrl) {
  const stroke = num(el.strokeWidth) > 0 ? `border:${num(el.strokeWidth)}px solid ${safeColor(el.stroke, '#000')};` : '';
  const shadow = el.shadow ? 'box-shadow:0 12px 32px rgba(30,20,60,.22);' : '';
  const radius = el.type === 'ellipse' ? 'border-radius:50%;' : `border-radius:${num(el.radius)}px;`;
  const face = `width:100%;height:100%;box-sizing:border-box;${stroke}${radius}`;
  let inner;
  if (el.type === 'text') {
    const family = String(el.fontFamily).replace(/[^\w\s-]/g, '');
    inner = `<div class="textContent" style="${face}${shadow ? 'text-shadow:0 4px 14px rgba(0,0,0,.25);' : ''}background:${safeColor(el.fill)};color:${el.pending ? 'transparent' : safeColor(el.color, '#000')};`
      + `font-family:'${family}','Pretendard',sans-serif;font-size:${num(el.fontSize, 16)}px;font-weight:${num(el.fontWeight, 400)};text-align:${['left', 'center', 'right', 'justify'].includes(el.align) ? el.align : 'left'};`
      + `line-height:${num(el.lineHeight, 1.35)};letter-spacing:${num(el.letterSpacing)}px;white-space:pre-wrap;word-break:keep-all;overflow-wrap:break-word;margin:0;padding:0;">${escapeHtml(el.text)}</div>`;
  } else if (el.type === 'image') {
    const src = assetUrl(el.assetId);
    inner = `<div style="${face}overflow:hidden;${shadow}background:${safeColor(el.fill)}"><img alt="${escapeHtml(el.name || '')}" src="${escapeHtml(src)}" draggable="false" style="display:block;width:100%;height:100%;object-fit:${['cover', 'contain', 'fill'].includes(el.fit) ? el.fit : 'cover'}"/></div>`;
  } else if (el.type === 'line') {
    inner = `<div style="position:absolute;left:0;right:0;top:50%;height:${Math.max(1, num(el.strokeWidth, 4))}px;margin-top:-${Math.max(1, num(el.strokeWidth, 4)) / 2}px;background:${safeColor(el.stroke, '#000')}"></div>`;
  } else {
    inner = `<div style="${face}${shadow}background:${safeColor(el.fill)}"></div>`;
  }
  return `<div class="el${el.pending ? ' pendingText' : ''}" data-id="${escapeHtml(el.id)}" style="${boxStyle(el)}">${inner}</div>`;
}

export function pageInnerHtml(page, project) {
  return page.elements.map((el) => elementHtml(el, (id) => project.assets[id] || '')).join('');
}

export function duplicateElements(elements, offset = 20) {
  const groupMap = new Map();
  return elements.map((el) => {
    const copy = { ...clone(el), id: uid('el'), x: el.x + offset, y: el.y + offset };
    if (el.groupId) {
      if (!groupMap.has(el.groupId)) groupMap.set(el.groupId, uid('group'));
      copy.groupId = groupMap.get(el.groupId);
    }
    return copy;
  });
}

/** 회전을 고려한 요소의 바깥 사각형 */
export function bounds(el) {
  const rad = (el.rot || 0) * Math.PI / 180;
  const w = Math.abs(el.w * Math.cos(rad)) + Math.abs(el.h * Math.sin(rad));
  const hh = Math.abs(el.w * Math.sin(rad)) + Math.abs(el.h * Math.cos(rad));
  const cx = el.x + el.w / 2; const cy = el.y + el.h / 2;
  return { x: cx - w / 2, y: cy - hh / 2, w, h: hh, cx, cy };
}
export function unionBounds(elements) {
  const list = elements.map(bounds);
  const x = Math.min(...list.map((b) => b.x)); const y = Math.min(...list.map((b) => b.y));
  const r = Math.max(...list.map((b) => b.x + b.w)); const b = Math.max(...list.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: b - y, cx: (x + r) / 2, cy: (y + b) / 2 };
}

export function alignElements(elements, mode, page) {
  const area = elements.length > 1 ? unionBounds(elements) : { x: 0, y: 0, w: page.w, h: page.h };
  for (const el of elements) {
    const b = bounds(el);
    if (mode === 'left') el.x += area.x - b.x;
    if (mode === 'centerX') el.x += area.x + area.w / 2 - b.cx;
    if (mode === 'right') el.x += area.x + area.w - (b.x + b.w);
    if (mode === 'top') el.y += area.y - b.y;
    if (mode === 'centerY') el.y += area.y + area.h / 2 - b.cy;
    if (mode === 'bottom') el.y += area.y + area.h - (b.y + b.h);
  }
}
export function distributeElements(elements, axis) {
  if (elements.length < 3) return;
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = [...elements].sort((a, b) => bounds(a)[axis] - bounds(b)[axis]);
  const all = unionBounds(sorted);
  const gap = (all[size] - sorted.reduce((sum, el) => sum + bounds(el)[size], 0)) / (sorted.length - 1);
  let cursor = all[axis];
  for (const el of sorted) { const b = bounds(el); el[axis] += cursor - b[axis]; cursor += b[size] + gap; }
}

/** 불러온 JSON 을 그대로 믿지 않고 필요한 모양만 남긴다. */
export function validateProject(data) {
  if (!data || data.schema !== 1 || !Array.isArray(data.pages) || !data.pages.length) throw new Error('MIRI 프로젝트 파일 형식이 아닙니다.');
  const project = createProject(String(data.name || '불러온 작업물').slice(0, 100), [], data.type === 'web' ? 'web' : 'canvas');
  for (const [key, value] of Object.entries(data.assets || {})) {
    if (/^[\w-]+$/.test(key) && /^data:image\/(png|jpe?g|webp|gif|svg\+xml)[;,]/i.test(value)) project.assets[key] = value;
  }
  project.pages = data.pages.map((page) => project.type === 'web'
    ? { id: uid('page'), name: String(page.name || ''), html: String(page.html || ''), sourceUrl: String(page.sourceUrl || '') }
    : {
      ...createPage(num(page.w, 794), num(page.h, 1123), safeColor(page.bg, '#ffffff')), name: String(page.name || ''),
      elements: (page.elements || []).filter((el) => ['text', 'rect', 'ellipse', 'line', 'image'].includes(el.type))
        .map((el) => ({ ...createElement(el.type, el), groupId: el.groupId || null, id: /^[\w-]+$/.test(el.id) ? el.id : uid('el') })),
    });
  return project;
}

/** 더는 쓰지 않는 그림(교체·모자이크 전 원본 등)을 파일에 싣지 않는다. */
export function pruneAssets(project) {
  const used = new Set((project.pages || []).flatMap((page) => (page.elements || []).map((el) => el.assetId)));
  return { ...project, assets: Object.fromEntries(Object.entries(project.assets || {}).filter(([id]) => used.has(id))) };
}
