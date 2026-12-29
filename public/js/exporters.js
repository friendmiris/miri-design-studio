import { h, openModal, toast, escapeHtml, formatBytes, safeFileName, loadScript, loadImage, makeCanvas } from './util.js';
import { elementHtml, pruneAssets } from './model.js';
import { embeddedFontCss, neededFontFiles, fontFaceCss, fontBlob } from './fonts.js';
import { sanitizeHtml } from './sanitize.js';

const vendor = (path) => new URL(`../vendor/${path}`, import.meta.url).href;
const visible = (page) => page.elements.filter((el) => !el.hidden);
const usedFonts = (pages) => new Set(pages.flatMap((p) => visible(p).filter((el) => el.type === 'text').map((el) => `${el.fontFamily}|${el.fontWeight}`)));
const bodyHtml = (page, urlFor) => visible(page).map((el) => elementHtml(el, urlFor)).join('');

async function svgToCanvas(xhtml, width, height, scale, background) {
  // data: URL 로 읽어야 캔버스가 오염되지 않는다.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject></svg>`;
  const image = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  await image.decode();
  await new Promise((resolve) => setTimeout(resolve, 120)); // 내장 글꼴이 적용될 시간
  const canvas = makeCanvas(width * scale, height * scale);
  const context = canvas.getContext('2d');
  if (background) { context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const toXhtml = (node) => new XMLSerializer().serializeToString(node);

export async function renderPageCanvas(project, page, scale = 2) {
  if (page.w * page.h * scale * scale > 60e6) throw new Error('이 크기는 브라우저가 만들 수 없습니다. 배율을 낮춰 주세요.');
  const css = await embeddedFontCss(usedFonts([page]));
  const host = document.createElement('div');
  host.innerHTML = `<style>${css}</style><div style="position:relative;width:${page.w}px;height:${page.h}px;overflow:hidden;background:${page.bg}">${bodyHtml(page, (id) => project.assets[id] || '')}</div>`;
  return svgToCanvas(toXhtml(host), page.w, page.h, scale);
}

export async function renderWebCanvas(page, width, scale = 2) {
  const frame = h('iframe', { sandbox: 'allow-same-origin', style: `position:fixed;left:-99999px;top:0;width:${width}px;height:800px;border:0` });
  const loaded = new Promise((resolve) => { frame.onload = resolve; });
  frame.srcdoc = sanitizeHtml(page.html);
  document.body.append(frame);
  await loaded;
  try {
    const doc = frame.contentDocument;
    const height = Math.min(12000, doc.documentElement.scrollHeight);
    doc.querySelectorAll('meta,[data-miri-hidden]').forEach((n) => n.remove());
    const style = doc.createElement('style');
    style.textContent = await embeddedFontCss(new Set(['Pretendard|400', 'Pretendard|700', 'Pretendard|800']));
    doc.head.append(style);
    let actualScale = scale;
    while (width * height * actualScale * actualScale > 40e6) actualScale *= 0.8;
    return await svgToCanvas(toXhtml(doc.documentElement), width, height, actualScale, '#ffffff');
  } finally { frame.remove(); }
}

const canvasBlob = (canvas, type = 'image/png', quality) => new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error('이미지를 만들지 못했습니다.')), type, quality));

export async function pngBlob(project, pageIndex, { scale = 3, webWidth = 1280 } = {}) {
  const page = project.pages[pageIndex];
  const canvas = project.type === 'web' ? await renderWebCanvas(page, webWidth, scale) : await renderPageCanvas(project, page, scale);
  return canvasBlob(canvas);
}

export async function pdfBlob(project, { webWidth = 1280 } = {}) {
  await loadScript(vendor('jspdf.umd.min.js'));
  let pdf;
  for (const page of project.pages) {
    const scale = project.type === 'web' ? 2 : Math.min(3.125, Math.sqrt(30e6 / (page.w * page.h)));
    const canvas = project.type === 'web' ? await renderWebCanvas(page, webWidth, scale) : await renderPageCanvas(project, page, scale);
    const wPx = project.type === 'web' ? webWidth : page.w; const hPx = canvas.height * wPx / canvas.width;
    const format = [wPx * 25.4 / 96, hPx * 25.4 / 96];
    const orientation = format[0] > format[1] ? 'landscape' : 'portrait';
    if (!pdf) pdf = new window.jspdf.jsPDF({ unit: 'mm', format, orientation, compress: true }); else pdf.addPage(format, orientation);
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, format[0], format[1], undefined, 'FAST');
  }
  return pdf.output('blob');
}

export const jsonText = (project) => JSON.stringify(pruneAssets(project), null, 1);

const viewerCss = 'html,body{margin:0;background:#eceaf4;font-family:Pretendard,sans-serif}.sheet{margin:24px auto;overflow:hidden;box-shadow:0 8px 30px #0002}.page{position:relative;overflow:hidden;transform-origin:0 0}';
export const viewerScript = "function fit(){document.querySelectorAll('.sheet').forEach(function(s){var p=s.firstElementChild,w=+p.dataset.w,h=+p.dataset.h,k=Math.min(1,(document.documentElement.clientWidth-16)/w);s.style.width=w*k+'px';s.style.height=h*k+'px';p.style.transform='scale('+k+')'})}addEventListener('resize',fit);fit();";

function canvasDocument(title, pages, urlFor, headExtra, scriptTag) {
  const sheets = pages.map((page) => `<div class="sheet"><div class="page" data-w="${page.w}" data-h="${page.h}" style="width:${page.w}px;height:${page.h}px;background:${page.bg}">${bodyHtml(page, urlFor)}</div></div>`).join('\n');
  return `<!doctype html>\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>${headExtra}</head>\n<body>\n${sheets}\n${scriptTag}</body></html>`;
}
const cleanWebHtml = (html, { visitor }) => {
  const doc = new DOMParser().parseFromString(sanitizeHtml(html, { addCsp: false }), 'text/html');
  if (visitor) {
    doc.querySelectorAll('[data-miri-hidden]').forEach((n) => n.remove());
    doc.querySelectorAll('*').forEach((n) => [...n.attributes].filter((a) => a.name.startsWith('data-miri')).forEach((a) => n.removeAttribute(a.name)));
  } else if (!doc.querySelector('#miriEditorCss')) { const style = doc.createElement('style'); style.id = 'miriEditorCss'; style.textContent = '[data-miri-hidden]{display:none!important}'; doc.head.append(style); }
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
};

/** 방문자용: 숨긴 요소와 편집 정보를 넣지 않는다. */
export async function visitorHtml(project, pageIndex) {
  if (project.type === 'web') return cleanWebHtml(project.pages[pageIndex ?? 0].html, { visitor: true });
  const pages = pageIndex === undefined ? project.pages : [project.pages[pageIndex]];
  const css = await embeddedFontCss(usedFonts(pages));
  return canvasDocument(project.name, pages, (id) => project.assets[id] || '', `<style>${css}${viewerCss}</style>`, `<script>${viewerScript}</script>`);
}

/** 편집용: 다시 가져오면 요소가 그대로 살아난다. 숨긴 레이어도 함께 저장된다. */
export async function editableHtml(project, pageIndex) {
  if (project.type === 'web') return cleanWebHtml(project.pages[pageIndex ?? 0].html, { visitor: false });
  const html = await visitorHtml(project);
  const data = JSON.stringify(pruneAssets(project)).replace(/</g, '\\u003c');
  return html.replace('</body></html>', () => `<script type="application/json" id="miriProject">${data}</script>\n</body></html>`);
}

const deployGuide = (name) => `${name} 배포 안내

[내용 확인] index.html 을 더블클릭해 브라우저에서 먼저 확인하세요.

[Vercel]  새 폴더에 이 ZIP을 풀고, 그 폴더에서
  npx vercel login
  npx vercel           (질문에서 '새 프로젝트'를 선택하세요. 기존 프로젝트에 연결하지 마세요.)
  npx vercel --prod

[GitHub Pages]  새 저장소를 만들고 압축을 푼 파일 전체를 올린 뒤
  Settings > Pages > Deploy from a branch > main / (root)

공개하면 누구나 볼 수 있습니다. 개인정보, 얼굴 사진(모자이크), 글꼴·이미지 사용 권한을 확인하세요.
`;

export async function zipBlob(project) {
  await loadScript(vendor('jszip.min.js'));
  const zip = new window.JSZip();
  const assetFiles = new Map();
  const assetPath = (dataUrl) => {
    if (!assetFiles.has(dataUrl)) {
      const match = /^data:image\/([\w+.-]+);base64,(.*)$/s.exec(dataUrl);
      if (!match) return dataUrl;
      const name = `assets/img-${assetFiles.size + 1}.${{ jpeg: 'jpg', 'svg+xml': 'svg' }[match[1]] || match[1]}`;
      zip.file(name, match[2], { base64: true });
      assetFiles.set(dataUrl, name);
    }
    return assetFiles.get(dataUrl);
  };
  const files = [];
  if (project.type === 'web') {
    project.pages.forEach((page, i) => {
      const html = cleanWebHtml(page.html, { visitor: true }).replace(/data:image\/[\w+.-]+;base64,[A-Za-z0-9+/=]+/g, (url) => `../${assetPath(url)}`);
      files.push([`pages/page-${i + 1}.html`, html]);
    });
  } else {
    const wanted = neededFontFiles(usedFonts(project.pages));
    for (const name of wanted) zip.file(`assets/${name}.woff2`, await fontBlob(name));
    zip.file('assets/viewer.css', fontFaceCss((name) => `${name}.woff2`, wanted) + viewerCss);
    zip.file('assets/viewer.js', viewerScript);
    project.pages.forEach((page, i) => files.push([`pages/page-${i + 1}.html`,
      canvasDocument(`${project.name} ${i + 1}`, [page], (id) => project.assets[id] ? `../${assetPath(project.assets[id])}` : '', '<link rel="stylesheet" href="../assets/viewer.css">', '<script src="../assets/viewer.js"></script>')]));
  }
  files.forEach(([name, html]) => zip.file(name, html));
  if (files.length === 1) zip.file('index.html', files[0][1].replaceAll('../assets/', 'assets/'));
  else zip.file('index.html', `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(project.name)}</title><style>body{font-family:sans-serif;max-width:560px;margin:48px auto;padding:0 20px}a{display:block;padding:16px;margin:10px 0;border:1px solid #ddd;border-radius:12px;text-decoration:none;color:#3b2fb0}</style></head><body><h1>${escapeHtml(project.name)}</h1>${files.map(([name], i) => `<a href="${name}">${i + 1}쪽 보기</a>`).join('')}</body></html>`);
  zip.file('배포안내.txt', deployGuide(project.name));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const area = h('textarea', { style: 'position:fixed;opacity:0' }); area.value = text; document.body.append(area); area.select();
    const ok = document.execCommand('copy'); area.remove(); return ok;
  }
}

let lastUrls = [];
export function downloadDialog(blob, fileName, { text } = {}) {
  lastUrls.splice(0, Math.max(0, lastUrls.length - 5)).forEach((u) => URL.revokeObjectURL(u));
  const url = URL.createObjectURL(blob); lastUrls.push(url);
  const link = h('a', { href: url, download: fileName, class: 'button primary', id: 'downloadLink' }, '다시 내려받기');
  const status = h('p', { class: 'muted', id: 'downloadStatus' }, '브라우저에 다운로드를 요청했습니다. 실제 저장 여부는 다운로드 목록에서 확인해 주세요.');
  openModal('파일이 준비됐습니다', h('div', {},
    h('p', {}, h('b', { id: 'downloadName' }, fileName), ` · ${formatBytes(blob.size)}`), status,
    h('div', { class: 'buttonRow' }, link,
      window.showSaveFilePicker ? h('button', { onclick: async () => {
        try {
          const handle = await window.showSaveFilePicker({ suggestedName: fileName });
          const writable = await handle.createWritable(); await writable.write(blob); await writable.close();
          status.textContent = '선택한 위치에 저장했습니다.';
        } catch (error) { if (error.name !== 'AbortError') toast(`저장하지 못했습니다: ${error.message}`, 'error'); }
      } }, '다른 이름으로 저장') : null,
      text ? h('button', { onclick: async () => toast(await copyText(text) ? '코드를 복사했습니다.' : '복사하지 못했습니다.') }, '코드 복사') : null)));
  link.click();
}

export async function runExport(kind, project, pageIndex, webWidth) {
  const base = safeFileName(project.name);
  const number = project.pages.length > 1 ? `-${pageIndex + 1}` : '';
  if (kind === 'png') return downloadDialog(await pngBlob(project, pageIndex, { webWidth, scale: project.type === 'web' ? 2 : 3 }), `${base}${number}.png`);
  if (kind === 'pdf') return downloadDialog(await pdfBlob(project, { webWidth }), `${base}.pdf`);
  if (kind === 'zip') return downloadDialog(await zipBlob(project), `${base}.zip`);
  const text = kind === 'json' ? jsonText(project) : kind === 'editHtml' ? await editableHtml(project, pageIndex) : await visitorHtml(project, project.type === 'web' ? pageIndex : undefined);
  const fileName = kind === 'json' ? `${base}.miri.json` : kind === 'editHtml' ? `${base}-편집용.html` : `${base}-방문자용.html`;
  downloadDialog(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/html' }), fileName, { text });
}
