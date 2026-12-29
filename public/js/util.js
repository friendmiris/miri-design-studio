export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const uid = (prefix = 'id') => prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const clone = (value) => structuredClone(value);
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const escapeHtml = (text = '') => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const formatBytes = (size) => size < 1024 ? `${size} B` : size < 1048576 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1048576).toFixed(2)} MB`;
export const safeFileName = (name) => (name || 'miri').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 60).trim() || 'miri';

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export function toast(message, type = 'info') {
  const box = $('#toastBox');
  const item = h('div', { class: `toast ${type}`, role: 'status' }, message);
  box.append(item);
  setTimeout(() => item.remove(), type === 'error' ? 7000 : 3500);
}

export function openModal(title, body, { wide = false, onClose } = {}) {
  const close = () => { overlay.remove(); onClose?.(); };
  const overlay = h('div', { class: 'overlay' },
    h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('button', { class: 'closeButton', 'aria-label': '닫기', onclick: close }, '✕')),
      h('div', { class: 'modalBody' }, body)));
  document.body.append(overlay);
  return { close, overlay };
}

export function readFile(file, as = 'DataURL') {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader['readAs' + as](file);
  });
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('이미지를 열 수 없습니다.'));
    image.src = src;
  });
}

export function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const script = h('script', { src });
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(new Error(`${src} 를 불러오지 못했습니다.`)); };
    document.head.append(script);
  });
}
