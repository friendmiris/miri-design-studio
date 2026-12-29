import { h, openModal, toast, makeCanvas, readFile } from './util.js';
import { createProject, createPage, createElement, addAsset } from './model.js';
import { inpaint, crop, textColorOf } from './imageTools.js';

const vendor = (path) => new URL(`../vendor/pdfjs/${path}`, import.meta.url).href;
let pdfjs;
async function loadPdfjs() {
  if (!pdfjs) { pdfjs = await import(vendor('pdf.min.mjs')); pdfjs.GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.mjs'); }
  return pdfjs;
}

const multiply = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** 연산 목록에서 비트맵 이미지 위치와 벡터 도형 수를 센다. */
async function inspectOperators(page, viewport, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList();
  let matrix = [1, 0, 0, 1, 0, 0]; const stack = []; const images = []; let vectors = 0;
  fnArray.forEach((fn, i) => {
    if (fn === OPS.save) stack.push(matrix);
    else if (fn === OPS.restore) matrix = stack.pop() || matrix;
    else if (fn === OPS.transform) matrix = multiply(matrix, argsArray[i]);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(matrix); if (argsArray[i][0]) matrix = multiply(matrix, argsArray[i][0]); }
    else if (fn === OPS.paintFormXObjectEnd) matrix = stack.pop() || matrix;
    else if (fn === OPS.constructPath) vectors++;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const m = multiply(viewport.transform, matrix);
      const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]]; const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
      images.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    }
  });
  return { images, vectors };
}

async function renderPage(page, viewport, withText) {
  const canvas = makeCanvas(viewport.width, viewport.height);
  const prototype = CanvasRenderingContext2D.prototype;
  const { fillText, strokeText } = prototype;
  if (!withText) { prototype.fillText = () => {}; prototype.strokeText = () => {}; }
  try { await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport, intent: 'print' }).promise; }
  finally { prototype.fillText = fillText; prototype.strokeText = strokeText; }
  return canvas;
}

function textLines(content, viewport, util) {
  const items = content.items.filter((item) => item.str && item.str.trim()).map((item) => {
    const m = util.transform(viewport.transform, item.transform);
    const size = Math.hypot(m[2], m[3]);
    return { str: item.str, fonts: [item.fontName], x: m[4], baseline: m[5], size, w: item.width * viewport.scale, angle: Math.atan2(m[1], m[0]) * 180 / Math.PI, family: content.styles[item.fontName]?.fontFamily || '' };
  }).sort((a, b) => a.baseline - b.baseline || a.x - b.x);
  const lines = [];
  for (const item of items) {
    const line = lines.find((l) => Math.abs(l.baseline - item.baseline) < item.size * 0.3 && Math.abs(l.size - item.size) < item.size * 0.2 && Math.abs(l.angle - item.angle) < 1 && item.x - (l.x + l.w) < item.size * 1.2 && item.x >= l.x);
    if (!line) { lines.push({ ...item }); continue; }
    const gap = item.x - (line.x + line.w);
    line.str += (gap > item.size * 0.18 && !line.str.endsWith(' ') ? ' ' : '') + item.str;
    line.w = item.x + item.w - line.x;
    line.fonts.push(...item.fonts);
  }
  return lines;
}

/** 두 렌더의 차이가 있어야 화면에 보이는 글자를 실제로 분리할 수 있다. */
function differs(a, b, rect) {
  const x = Math.max(0, Math.floor(rect.x)); const y = Math.max(0, Math.floor(rect.y));
  const w = Math.max(1, Math.min(a.width - x, Math.ceil(rect.w))); const hh = Math.max(1, Math.min(a.height - y, Math.ceil(rect.h)));
  const first = a.getContext('2d').getImageData(x, y, w, hh).data; const second = b.getContext('2d').getImageData(x, y, w, hh).data;
  let count = 0;
  for (let i = 0; i < first.length; i += 4) if (Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2]) > 30) count++;
  return count > 6;
}

export async function analyzePdf(data) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data, cMapUrl: vendor('cmaps/'), cMapPacked: true, standardFontDataUrl: vendor('standard_fonts/'), isEvalSupported: false }).promise;
  const report = [];
  for (let number = 1; number <= Math.min(doc.numPages, 50); number++) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 96 / 72 });
    const content = await page.getTextContent();
    const ops = await inspectOperators(page, viewport, lib.OPS);
    report.push({ number, textCount: content.items.filter((i) => i.str?.trim()).length, imageCount: ops.images.length, vectorCount: ops.vectors });
  }
  return { doc, lib, report, total: doc.numPages };
}

export async function buildPdfProject(name, { doc, lib }, pageNumbers, { splitImages = false } = {}) {
  const project = createProject(name, []);
  for (const number of pageNumbers) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 96 / 72 });
    const sharp = page.getViewport({ scale: 96 / 72 * 2 });
    const full = await renderPage(page, sharp, true);
    const bare = await renderPage(page, sharp, false);
    const content = await page.getTextContent();
    const texts = [];
    let kept = 0;
    const painted = []; // 도형으로 그려져 렌더 단계에서 뺄 수 없는 글자(Type3)의 자리
    const fontOf = (id) => page.commonObjs.has(id) ? page.commonObjs.get(id) : null;
    for (const line of textLines(content, viewport, lib.Util)) {
      const box = { x: line.x, y: line.baseline - line.size * 0.92, w: line.w, h: line.size * 1.2 };
      const scaled = { x: box.x * 2, y: box.y * 2, w: box.w * 2, h: box.h * 2 };
      const asPath = line.fonts.some((id) => fontOf(id)?.type === 'Type3');
      if (Math.abs(line.angle) > 1 || (!asPath && !differs(full, bare, scaled))) { kept++; continue; }
      if (asPath) painted.push(scaled);
      const bold = line.fonts.some((id) => /bold|black|heavy/i.test(fontOf(id)?.name || ''));
      const serif = /serif/i.test(line.family) && !/sans/i.test(line.family);
      texts.push(createElement('text', {
        name: line.str.slice(0, 16), text: line.str, x: Math.round(box.x), y: Math.round(line.baseline - line.size * 1.0),
        w: Math.ceil(line.w * 1.06) + 8, h: Math.ceil(line.size * 1.25), fontSize: Math.round(line.size * 10) / 10,
        lineHeight: 1.2, fontWeight: bold ? 700 : 400, fontFamily: serif ? 'Nanum Myeongjo' : 'Pretendard', color: textColorOf(full, scaled),
      }));
    }
    // 분리하지 못한 글자(회전·도형 처리)가 있으면 배경에 남아 있도록 해당 부분을 원본에서 다시 덮는다.
    if (kept) toast(`${number}쪽: 분리할 수 없는 글자 ${kept}개는 배경에 그대로 두었습니다.`);
    let background = painted.length ? inpaint(bare, painted, 3) : bare;
    if (kept) {
      const context = background.getContext('2d');
      for (const line of textLines(content, viewport, lib.Util).filter((l) => Math.abs(l.angle) > 1)) {
        const r = line.size * 2; const x = (line.x - r) * 2; const y = (line.baseline - line.w - r) * 2; const side = (line.w + r * 2) * 2;
        context.drawImage(full, x, y, side, side, x, y, side, side);
      }
    }
    const frame = { x: 0, y: 0, w: Math.round(viewport.width), h: Math.round(viewport.height) };
    const pictures = [];
    if (splitImages) {
      const ops = await inspectOperators(page, viewport, lib.OPS);
      const usable = ops.images.filter((r) => r.w > 16 && r.h > 16 && r.w * r.h < frame.w * frame.h * 0.8);
      const source = background;
      usable.forEach((r, i) => pictures.push(createElement('image', { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), name: `PDF 이미지 ${i + 1}`, fit: 'fill', assetId: addAsset(project, crop(source, { x: r.x * 2, y: r.y * 2, w: r.w * 2, h: r.h * 2 }).toDataURL('image/png')) })));
      if (usable.length) { const copy = makeCanvas(source.width, source.height); copy.getContext('2d').drawImage(source, 0, 0); background = inpaint(copy, usable.map((r) => ({ x: r.x * 2, y: r.y * 2, w: r.w * 2, h: r.h * 2 })), 1); }
    }
    project.pages.push(createPage(frame.w, frame.h, '#ffffff', [
      createElement('image', { ...frame, name: '원본 보존', hidden: true, locked: true, fit: 'fill', assetId: addAsset(project, full.toDataURL('image/png')) }),
      createElement('image', { ...frame, name: 'PDF 배경(벡터·이미지)', locked: true, fit: 'fill', assetId: addAsset(project, background.toDataURL('image/png')) }),
      ...pictures, ...texts,
    ]));
  }
  return project;
}

export async function importPdfFile(file, onReady) {
  const analysis = await analyzePdf(new Uint8Array(await readFile(file, 'ArrayBuffer')));
  const scanned = analysis.report.every((p) => p.textCount === 0);
  const checks = analysis.report.map((p) => h('input', { type: 'checkbox', checked: true, value: p.number }));
  const images = h('input', { type: 'checkbox' });
  const modal = openModal('PDF 가져오기', h('div', {},
    h('p', { class: 'notice' }, scanned
      ? '텍스트 정보가 없는 스캔 PDF로 보입니다. 글자는 분리되지 않고 페이지가 그림으로 들어갑니다. 글자를 고치려면 가져온 뒤 속성 패널의 “글자·영역 인식”을 사용하세요.'
      : '텍스트 정보가 있는 쪽은 글자를 따로 분리합니다. 벡터 도형은 배경 그림에 남습니다. 글꼴은 비슷한 글꼴로 바뀝니다.'),
    analysis.total > 50 ? h('p', { class: 'warn' }, `전체 ${analysis.total}쪽 중 앞의 50쪽만 가져올 수 있습니다.`) : null,
    h('table', { class: 'report' }, h('tr', {}, ...['가져오기', '쪽', '글자 조각', '이미지', '벡터 경로'].map((t) => h('th', {}, t))),
      ...analysis.report.map((p, i) => h('tr', {}, h('td', {}, checks[i]), h('td', {}, String(p.number)), h('td', {}, String(p.textCount)), h('td', {}, String(p.imageCount)), h('td', {}, String(p.vectorCount))))),
    h('label', { class: 'check' }, images, '포함된 이미지도 따로 분리(겹친 디자인은 어긋날 수 있음)'),
    h('div', { class: 'buttonRow end' }, h('button', { class: 'primary', id: 'applyPdf', onclick: async (e) => {
      const pages = checks.filter((c) => c.checked).map((c) => Number(c.value));
      if (!pages.length) return toast('쪽을 하나 이상 선택해 주세요.');
      e.target.disabled = true; e.target.textContent = '가져오는 중…';
      try { const project = await buildPdfProject(file.name.replace(/\.pdf$/i, ''), analysis, pages, { splitImages: images.checked }); modal.close(); onReady(project); }
      catch (error) { toast(`PDF를 가져오지 못했습니다: ${error.message}`, 'error'); e.target.disabled = false; e.target.textContent = '가져오기'; }
    } }, '가져오기'))), { wide: true });
}
