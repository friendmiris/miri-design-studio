import { h, openModal, toast, readFile } from './util.js';
import { createProject, createPage, createElement, addAsset, validateProject } from './model.js';
import { sanitizeHtml } from './sanitize.js';

export const snapshotCode = `(()=>{const c=document.documentElement.cloneNode(true);c.querySelectorAll('script,noscript,iframe,object,embed,input[type=hidden],input[type=password],[data-miri-private]').forEach(n=>n.remove());c.querySelectorAll('input').forEach(n=>n.removeAttribute('value'));c.querySelectorAll('textarea').forEach(n=>n.textContent='');let css='';for(const s of document.styleSheets){try{for(const r of s.cssRules)css+=r.cssText+'\\n'}catch(e){}}c.querySelectorAll('style,link').forEach(n=>n.remove());const st=document.createElement('style');st.textContent=css;(c.querySelector('head')||c).append(st);const o='<!doctype html>'+c.outerHTML;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([o],{type:'text/html'}));a.download='snapshot.html';a.click()})()`;

export function htmlProject(html, name, sourceUrl = '') {
  const clean = sanitizeHtml(html, { addCsp: false });
  const project = createProject(name || new DOMParser().parseFromString(clean, 'text/html').title || '웹페이지', [], 'web');
  project.pages = [{ id: createPage().id, name: '', html: clean, sourceUrl }];
  return project;
}

/** MIRI 가 내보낸 편집용 HTML 은 요소 정보 그대로 다시 연다. */
export function projectFromHtml(html, name) {
  const data = new DOMParser().parseFromString(html, 'text/html').querySelector('script#miriProject[type="application/json"]');
  if (data) return validateProject(JSON.parse(data.textContent));
  return htmlProject(html, name);
}

export async function importHtmlFile(file, onReady) {
  if (file.size > 8 * 1048576) throw new Error('HTML 파일은 8MB 이하만 가져올 수 있습니다.');
  onReady(projectFromHtml(await readFile(file, 'Text'), file.name.replace(/\.html?$/i, '')));
}

export async function fetchSite(url, accessCode = '', token = '') {
  const response = await fetch('/api/import', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-miri-request': '1', ...(accessCode && { 'x-miri-code': accessCode }), ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ url }),
  }).catch(() => { throw new Error('가져오기 서버에 연결할 수 없습니다. 시작 파일(start.bat)로 실행했는지 확인해 주세요.'); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '이 주소에서는 가져오기 서버를 사용할 수 없습니다(정적 호스팅).');
  return data;
}

/** 지금 화면 배치를 측정해 캔버스 요소로 옮긴다. 원본 웹 작업물은 그대로 남는다. */
export function webToCanvas(sourceProject, doc, name) {
  const view = doc.defaultView;
  const project = createProject(`${name} (요소 분리)`, []);
  const root = doc.documentElement;
  const width = root.clientWidth; const height = Math.min(12000, root.scrollHeight);
  const elements = [];
  const rectOf = (r) => ({ x: Math.round(r.left + view.scrollX), y: Math.round(r.top + view.scrollY), w: Math.round(r.width), h: Math.round(r.height) });
  const bgOf = (style) => style.backgroundImage.startsWith('linear-gradient') ? style.backgroundImage : /rgba\(.*,\s*0\)|transparent/.test(style.backgroundColor) ? '' : style.backgroundColor;
  for (const node of [doc.body, ...doc.body.querySelectorAll('*')]) {
    const style = view.getComputedStyle(node);
    const box = node.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || box.width < 2 || box.height < 2) continue;
    const fill = bgOf(style);
    const border = parseFloat(style.borderTopWidth) || 0;
    if (node !== doc.body && (fill || border)) {
      elements.push(createElement('rect', { ...rectOf(box), name: node.tagName.toLowerCase(), fill: fill || 'transparent', radius: parseFloat(style.borderTopLeftRadius) || 0, strokeWidth: border, stroke: style.borderTopColor, opacity: Number(style.opacity), shadow: style.boxShadow !== 'none' }));
    }
    if (node.tagName === 'IMG' && node.src.startsWith('data:')) {
      elements.push(createElement('image', { ...rectOf(box), name: node.alt || '이미지', assetId: addAsset(project, node.src), fit: style.objectFit === 'contain' ? 'contain' : 'cover' }));
      continue;
    }
    const own = [...node.childNodes].filter((c) => c.nodeType === 3 && c.textContent.trim());
    if (!own.length) continue;
    const range = doc.createRange(); range.setStartBefore(own[0]); range.setEndAfter(own.at(-1));
    const textBox = rectOf(range.getBoundingClientRect());
    const inner = rectOf(box);
    const value = own.map((c) => c.textContent).join(' ').replace(/\s+/g, ' ').trim();
    const size = parseFloat(style.fontSize);
    const align = ['center', 'right', 'justify'].includes(style.textAlign) ? style.textAlign : 'left';
    elements.push(createElement('text', {
      name: value.slice(0, 16), text: value, color: style.color, fontSize: size, fontWeight: Number(style.fontWeight) || 400, align,
      x: align === 'left' ? textBox.x : inner.x, y: textBox.y - Math.round(size * 0.1), w: align === 'left' ? Math.max(textBox.w, 20) + 8 : inner.w,
      h: Math.max(textBox.h, Math.round(size * 1.3)), lineHeight: (parseFloat(style.lineHeight) || size * 1.3) / size,
    }));
  }
  const bodyFill = bgOf(view.getComputedStyle(doc.body)) || bgOf(view.getComputedStyle(root)) || '#ffffff';
  project.pages = [createPage(width, height, bodyFill, elements)];
  return project;
}

export function pasteHtmlDialog(onReady) {
  const area = h('textarea', { rows: 14, id: 'pasteArea', placeholder: '<!doctype html> 코드를 붙여넣으세요', class: 'codeArea' });
  const modal = openModal('HTML 코드 붙여넣기', h('div', {}, area,
    h('p', { class: 'muted' }, '스크립트와 폼 입력값은 제거됩니다. 외부 CSS·이미지 주소는 불러오지 않습니다.'),
    h('div', { class: 'buttonRow end' }, h('button', { class: 'primary', id: 'applyPaste', onclick: () => {
      if (!area.value.trim()) return toast('코드를 붙여넣어 주세요.');
      try { const project = projectFromHtml(area.value, ''); modal.close(); onReady(project); } catch (error) { toast(error.message, 'error'); }
    } }, '가져오기'))), { wide: true });
}
