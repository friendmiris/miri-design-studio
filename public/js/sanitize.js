const blockedTags = 'script,noscript,iframe,frame,frameset,object,embed,applet,base,portal,template,link,meta[http-equiv]';
const urlAttributes = ['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'background'];
const csp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'";

export function sanitizeCss(css) {
  // CSS 안의 이스케이프로 url( 을 숨길 수 있어, 문자 이스케이프를 먼저 푼다.
  const decoded = String(css || '').replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex) => { const code = parseInt(hex, 16); return code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : ''; }).replace(/\\([a-z])/gi, '$1');
  return decoded
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!data:(?:image|font|application\/(?:font|x-font))|#)[^)]*\)/gi, 'none')
    .replace(/(?:-webkit-)?image-set\s*\([^;}]*/gi, 'none')
    .replace(/expression\s*\(|-moz-binding|behavior\s*:/gi, '')
    .replace(/<\/?style/gi, '');
}

/**
 * HTML 을 실행 가능한 요소 없이 다시 만든다.
 * removedForms: 폼 입력값과 숨은 토큰 필드도 지운다.
 */
export function sanitizeHtml(html, { addCsp = true } = {}) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll(blockedTags).forEach((node) => node.remove());
  // 토큰 등이 담기는 meta 는 화면에 필요한 것만 남기고 지운다.
  doc.querySelectorAll('meta').forEach((node) => { if (!node.hasAttribute('charset') && !/^(viewport|description)$/i.test(node.getAttribute('name') || '')) node.remove(); });
  doc.querySelectorAll('animate,set,animateMotion,animateTransform,foreignObject').forEach((node) => node.remove());
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  const comments = []; while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach((node) => node.remove());
  doc.querySelectorAll('input[type="hidden" i],input[type="password" i],[data-miri-private]').forEach((node) => node.remove());
  doc.querySelectorAll('input').forEach((node) => { node.removeAttribute('value'); node.removeAttribute('checked'); });
  doc.querySelectorAll('textarea').forEach((node) => { node.textContent = ''; });
  doc.querySelectorAll('option[selected]').forEach((node) => node.removeAttribute('selected'));
  doc.querySelectorAll('*').forEach((node) => {
    for (const attribute of [...node.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'ping' || name === 'srcset' || name === 'nonce' || /csrf|token|secret|api-?key|session/.test(name)) node.removeAttribute(attribute.name);
      else if (urlAttributes.includes(name)) {
        const link = node.tagName === 'A' || node.tagName === 'AREA';
        const allowed = link && name === 'href' ? /^(https?:|mailto:|tel:|#|[^:]*$)/.test(value) : /^(data:image\/|#)/.test(value);
        if (!allowed) node.removeAttribute(attribute.name);
        else if (link && /[?&](token|key|auth|session|sig|signature)=/.test(value)) node.setAttribute('href', attribute.value.split('?')[0]);
      } else if (name === 'style') node.setAttribute('style', sanitizeCss(attribute.value));
    }
  });
  doc.querySelectorAll('style').forEach((node) => { node.textContent = sanitizeCss(node.textContent); });
  if (addCsp) {
    const meta = doc.createElement('meta'); meta.httpEquiv = 'Content-Security-Policy'; meta.content = csp;
    doc.head.prepend(meta);
  }
  if (!doc.querySelector('meta[charset]')) { const meta = doc.createElement('meta'); meta.setAttribute('charset', 'utf-8'); doc.head.prepend(meta); }
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

/** 편집용 표시를 걷어낸 HTML */
export function serializeDocument(doc) {
  const root = doc.documentElement.cloneNode(true);
  root.querySelector('#miriEditorStyle')?.remove();
  root.querySelectorAll('meta[http-equiv]').forEach((n) => n.remove());
  [root, ...root.querySelectorAll('*')].forEach((n) => { n.removeAttribute('data-miri-sel'); n.removeAttribute('contenteditable'); });
  return `<!doctype html>\n${root.outerHTML}`;
}
