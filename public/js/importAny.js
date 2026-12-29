// 무엇을 올리든 캔버스 작업물로 만든다.
import { makeCanvas, loadImage, readFile } from './util.js';
import { createProject, createPage, createElement, addAsset, validateProject } from './model.js';
import { sanitizeHtml } from './sanitize.js';
import { decompose } from './decompose.js';

export async function imageToCanvas(source, maxSide = 2000) {
  const image = await loadImage(source);
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = makeCanvas(image.naturalWidth * scale, image.naturalHeight * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function fromImage(file, onStatus) {
  const canvas = await imageToCanvas(await readFile(file));
  const project = createProject(file.name.replace(/\.\w+$/, '') || '가져온 이미지', []);
  const { bg, elements, keptOriginal } = await decompose(project, canvas, { onStatus });
  if (keptOriginal) project.notice = '장식이 많은 디자인이라 원본을 그대로 뒀어요. 글자는 두 번 눌러 고치고, 그림은 ✂ 떼기로 드래그하세요.';
  project.pages = [createPage(canvas.width, canvas.height, bg, elements)];
  return project;
}

async function fromPdf(file, onStatus) {
  const { analyzePdf, buildPdfProject } = await import('./importPdf.js');
  const analysis = await analyzePdf(new Uint8Array(await readFile(file, 'ArrayBuffer')));
  const project = createProject(file.name.replace(/\.pdf$/i, ''), []);
  const count = Math.min(analysis.report.length, 20);
  for (let i = 0; i < count; i++) {
    onStatus(`PDF ${i + 1}/${count}쪽을 나누는 중…`);
    const info = analysis.report[i];
    const scanned = info.textCount === 0;
    const built = await buildPdfProject(project.name, analysis, [info.number], { splitImages: !scanned });
    Object.assign(project.assets, built.assets);
    const page = built.pages[0];
    // 원본 보존 층은 버리고, 배경 그림은 다시 도형·그림으로 나눈다.
    const [original, back, ...rest] = page.elements;
    const source = await imageToCanvas(project.assets[(scanned ? original : back).assetId], Math.min(2000, Math.max(page.w, page.h) * (scanned ? 1 : 2)));
    const split = await decompose(project, source, { ocr: scanned, factor: page.w / source.width, onStatus });
    page.bg = split.bg;
    page.elements = [...split.elements, ...rest];
    project.pages.push(page);
  }
  if (analysis.total > count) project.notice = `${analysis.total}쪽 중 앞의 ${count}쪽만 가져왔습니다.`;
  return project;
}

/* ---------- HTML ---------- */
const inlineTags = new Set(['SPAN', 'B', 'STRONG', 'EM', 'I', 'U', 'BR', 'A', 'SMALL', 'MARK', 'SUP', 'SUB', 'FONT', 'CODE']);
const clear = (color) => !color || color === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(color);

export function domToProject(doc, name) {
  const view = doc.defaultView;
  const project = createProject(name, []);
  const root = doc.documentElement;
  const width = root.clientWidth; const height = Math.min(8000, Math.max(root.scrollHeight, 400));
  const elements = [];
  const rectOf = (r) => ({ x: Math.round(r.left + view.scrollX), y: Math.round(r.top + view.scrollY), w: Math.round(r.width), h: Math.round(r.height) });
  const bodyStyle = view.getComputedStyle(doc.body);
  const rootStyle = view.getComputedStyle(root);
  const pageColor = !clear(bodyStyle.backgroundColor) ? bodyStyle.backgroundColor : !clear(rootStyle.backgroundColor) ? rootStyle.backgroundColor : '#ffffff';
  const bodyImage = bodyStyle.backgroundImage.startsWith('linear-gradient') ? bodyStyle.backgroundImage : '';
  const addImage = (rect, data, props) => elements.push(createElement('image', { ...rect, assetId: addAsset(project, data), name: '그림', ...props }));
  const walk = (node) => {
    if (elements.length > 600) return;
    const style = view.getComputedStyle(node);
    const box = node.getBoundingClientRect();
    if (style.display === 'none' || Number(style.opacity) === 0) return;
    const visible = style.visibility !== 'hidden' && box.width >= 2 && box.height >= 2;
    const rect = rectOf(box);
    const radius = style.borderTopLeftRadius.endsWith('%') ? Math.min(box.width, box.height) * parseFloat(style.borderTopLeftRadius) / 100 : parseFloat(style.borderTopLeftRadius) || 0;
    if (visible && node !== doc.body) {
      const gradient = style.backgroundImage.startsWith('linear-gradient') ? style.backgroundImage : '';
      const fill = gradient || (clear(style.backgroundColor) ? '' : style.backgroundColor);
      const border = clear(style.borderTopColor) ? 0 : parseFloat(style.borderTopWidth) || 0;
      if (fill || border) elements.push(createElement('rect', { ...rect, name: '상자', fill: fill || 'transparent', radius, strokeWidth: border, stroke: style.borderTopColor, opacity: Number(style.opacity), shadow: style.boxShadow !== 'none' }));
      const picture = /^url\("(data:image\/[^"]+)"\)/.exec(style.backgroundImage);
      if (picture) addImage(rect, picture[1], { fit: style.backgroundSize === 'contain' ? 'contain' : 'cover', radius });
    }
    if (node.tagName === 'IMG') {
      if (visible && node.src.startsWith('data:')) addImage(rect, node.src, { fit: style.objectFit === 'contain' ? 'contain' : 'cover', radius });
      return;
    }
    if (node.tagName.toLowerCase() === 'svg') {
      if (visible) {
        const copy = node.cloneNode(true);
        copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', box.width); copy.setAttribute('height', box.height);
        copy.style.color = style.color;
        addImage(rect, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`, { fit: 'fill' });
      }
      return;
    }
    // 굵게·색 같은 부분 꾸밈만 있는 문단은 글 상자 하나로 만든다.
    const inline = [...node.querySelectorAll('*')].every((c) => inlineTags.has(c.tagName) && view.getComputedStyle(c).display.startsWith('inline') && clear(view.getComputedStyle(c).backgroundColor));
    const own = [...node.childNodes].filter((c) => c.nodeType === 3 && c.textContent.trim());
    if (own.length && visible) {
      const range = doc.createRange();
      if (inline) range.selectNodeContents(node); else { range.setStartBefore(own[0]); range.setEndAfter(own.at(-1)); }
      const textBox = rectOf(range.getBoundingClientRect());
      const value = (inline ? node.innerText : own.map((c) => c.textContent).join(' ').replace(/\s+/g, ' ')).trim();
      const size = parseFloat(style.fontSize);
      const lineHeight = (parseFloat(style.lineHeight) || size * 1.35) / size;
      const align = ['center', 'right', 'justify'].includes(style.textAlign) ? style.textAlign : 'left';
      const lines = Math.max(1, Math.round(textBox.h / (size * lineHeight)));
      elements.push(createElement('text', {
        name: value.slice(0, 16), text: value, color: style.color, fontSize: size, fontWeight: Number(style.fontWeight) || 400, align, lineHeight,
        x: align === 'left' ? textBox.x : rect.x, y: textBox.y - Math.round((size * lineHeight - size * 1.2) / 2),
        w: align === 'left' ? Math.max(textBox.w, 20) + Math.ceil(size * 0.4) : rect.w, h: Math.ceil(lines * size * lineHeight),
      }));
    }
    if (!(own.length && inline)) [...node.children].forEach(walk);
  };
  walk(doc.body);
  project.pages = [createPage(width, height, bodyImage || pageColor, elements)];
  return project;
}

export async function fromHtml(html, name) {
  const saved = new DOMParser().parseFromString(html, 'text/html').querySelector('script#miriProject[type="application/json"]');
  if (saved) return validateProject(JSON.parse(saved.textContent));
  const clean = sanitizeHtml(html, { addCsp: false });
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText = 'position:fixed;left:-99999px;top:0;width:1280px;height:800px;border:0';
  const loaded = new Promise((resolve) => { frame.onload = resolve; });
  frame.srcdoc = clean;
  document.body.append(frame);
  await loaded;
  try {
    await frame.contentDocument.fonts.ready;
    const project = domToProject(frame.contentDocument, name || frame.contentDocument.title || '웹페이지');
    if (!project.pages[0].elements.length) throw new Error('화면에 보이는 내용이 없습니다. 자바스크립트로 그려지는 페이지는 주소로 가져올 수 없어요. 화면을 캡처해서 이미지로 올려 주세요.');
    return project;
  } finally { frame.remove(); }
}

export async function fromUrl(url, code, onStatus) {
  onStatus('사이트를 가져오는 중…');
  const full = /^[a-z]+:\/\//i.test(url) ? url : `https://${url}`;
  const response = await fetch('/api/import', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-miri-request': '1', ...(code && { 'x-miri-code': code }) },
    body: JSON.stringify({ url: full }),
  }).catch(() => { throw new Error('가져오기 서버에 연결할 수 없습니다.'); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '주소를 가져오지 못했습니다.'), { status: response.status });
  onStatus('요소로 나누는 중…');
  const project = await fromHtml(data.html, data.title);
  if (data.skipped?.length) project.notice = `외부에 있는 파일 ${data.skipped.length}개(그림·글꼴 등)는 빠졌습니다.`;
  return project;
}

export async function fromFile(file, onStatus) {
  const name = file.name.toLowerCase();
  if (file.size > 40 * 1048576) throw new Error('40MB 이하 파일만 올릴 수 있습니다.');
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) return fromImage(file, onStatus);
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return fromPdf(file, onStatus);
  if (file.type === 'text/html' || /\.html?$/.test(name)) return fromHtml(await readFile(file, 'Text'), file.name.replace(/\.html?$/i, ''));
  throw new Error('이미지(PNG·JPG·WEBP), PDF, HTML 파일을 올려 주세요.');
}
