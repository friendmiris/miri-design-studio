import { elementHtml } from './model.js';

const patterns = [
  ['이메일 주소', /[\w.+-]+@[\w-]+\.[\w.]{2,}/g],
  ['전화번호', /(?<!\d)01[016789][-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g],
  ['주민등록번호 형태', /(?<!\d)\d{6}-[1-4]\d{6}(?!\d)/g],
  ['카드번호 형태', /(?<!\d)(?:\d{4}[- ]){3}\d{4}(?!\d)/g],
  ['비밀 키·토큰 형태', /(sk-[\w-]{16,}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}|ghp_\w{30,}|service_role)/g],
  ['비밀번호로 보이는 표기', /(비밀번호|password|관리자 ?번호)\s*[:=]\s*\S+/gi],
];

/** 공개 전에 사람이 확인해야 할 항목. 자동 검사라 빠지는 것이 있을 수 있다. */
export function privacyScan(project) {
  const findings = []; let images = 0; const links = new Set();
  project.pages.forEach((page, i) => {
    let text; let html;
    if (project.type === 'web') {
      const doc = new DOMParser().parseFromString(page.html, 'text/html');
      doc.querySelectorAll('[data-miri-hidden],style').forEach((n) => n.remove());
      images += doc.querySelectorAll('img').length;
      text = doc.body.textContent; html = doc.body.innerHTML;
    } else {
      const shown = page.elements.filter((el) => !el.hidden);
      images += shown.filter((el) => el.type === 'image').length;
      text = shown.filter((el) => el.type === 'text').map((el) => el.text).join('\n');
      html = shown.filter((el) => el.type !== 'image').map((el) => elementHtml(el, () => '')).join('');
    }
    const scanned = `${text}\n${html.replace(/data:[^"')]+/g, '')}`;
    for (const [label, pattern] of patterns) {
      const found = [...new Set(scanned.match(pattern) || [])];
      if (found.length) findings.push({ page: i + 1, label, samples: found.slice(0, 3).map((v) => v.length > 8 ? `${v.slice(0, 4)}…${v.slice(-2)}` : v) });
    }
    (scanned.match(/https?:\/\/[^\s"'<>)]+/g) || []).filter((u) => !u.startsWith('http://www.w3.org')).forEach((u) => links.add(u.split('?')[0]));
  });
  return { findings, images, links: [...links] };
}
