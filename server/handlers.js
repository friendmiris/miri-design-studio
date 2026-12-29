import { safeFetch, FetchError } from './safeFetch.js';

const allowedDomains = () => (process.env.ALLOWED_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);

function decode(body, type) {
  const head = body.subarray(0, 2048).toString('latin1');
  const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /charset=["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
  try { return new TextDecoder(charset.toLowerCase()).decode(body); } catch { return body.toString('utf8'); }
}
const attr = (tag, name) => (new RegExp(`(?<![\\w-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined) || '').replace(/&amp;/g, '&');

/**
 * 페이지와, 같은 호스트의 CSS·이미지만 data URL 로 묶는다.
 * 스크립트 제거 등 정제는 브라우저(sanitize.js)가 DOM 파서로 다시 한다.
 */
export async function importPage(url, fetcher = safeFetch) {
  const deadline = Date.now() + 20_000;
  const options = { allowedDomains: allowedDomains(), deadline };
  const page = await fetcher(url, { ...options, maxBytes: 2_000_000 });
  if (page.status === 401 || page.status === 403) throw new FetchError('로그인이나 권한이 필요한 페이지입니다. 우회하지 않습니다.', 403);
  if (page.status !== 200) throw new FetchError(`사이트가 ${page.status} 응답을 보냈습니다.`, 502);
  if (!page.type.includes('text/html') && !page.type.includes('application/xhtml')) throw new FetchError('HTML 페이지 주소가 아닙니다.');
  const base = new URL(page.url);
  let html = decode(page.body, page.type);
  const skipped = [];
  let budget = 2_800_000; let count = 0;
  const cache = new Map();
  const asset = async (reference, from, kind) => {
    if (!reference || reference.startsWith('data:') || reference.startsWith('#')) return null;
    let target;
    try { target = new URL(reference, from); } catch { return null; }
    if (cache.has(target.href)) return cache.get(target.href);
    if (target.hostname !== base.hostname || count >= 40 || budget <= 0) { skipped.push(target.origin + target.pathname); return null; }
    count++;
    try {
      const file = await fetcher(target.href, { ...options, sameHost: base.hostname, maxBytes: Math.min(budget, 1_200_000) });
      const ok = file.status === 200 && (kind === 'css' ? file.type.includes('text/css') : /^(image|font)\//.test(file.type) || /font/.test(file.type));
      if (!ok) throw new Error('type');
      budget -= file.body.length;
      const result = kind === 'css' ? { text: decode(file.body, file.type), url: file.url } : `data:${file.type.split(';')[0]};base64,${file.body.toString('base64')}`;
      cache.set(target.href, result);
      return result;
    } catch { skipped.push(target.origin + target.pathname); return null; }
  };
  const inlineCss = async (css, from) => {
    const references = [...new Set([...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)].map((m) => m[1]))];
    for (const reference of references) {
      const data = await asset(reference, from, 'file');
      if (data) css = css.replace(new RegExp(`url\\(\\s*['"]?${reference.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?\\s*\\)`, 'g'), () => `url("${data}")`);
    }
    return css;
  };
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  for (const match of [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]) {
    const css = await inlineCss(match[1], base);
    html = html.replace(match[0], () => `<style>${css}</style>`);
  }
  for (const [tag] of [...html.matchAll(/<link\b[^>]*>/gi)]) {
    if (!/stylesheet/i.test(attr(tag, 'rel'))) continue;
    const sheet = await asset(attr(tag, 'href'), base, 'css');
    const media = attr(tag, 'media').replace(/[<>"]/g, '');
    const css = sheet ? (await inlineCss(sheet.text, sheet.url)).replace(/<\/style/gi, '') : '';
    html = html.replace(tag, () => sheet ? `<style${media ? ` media="${media}"` : ''}>${css}</style>` : '');
  }
  for (const [tag] of [...html.matchAll(/<img\b[^>]*>/gi)]) {
    const data = await asset(attr(tag, 'data-src') || attr(tag, 'src'), base, 'file');
    if (data) html = html.replace(tag, () => tag.replace(/\s(?:src|srcset|data-src|sizes|loading)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/^<img/i, `<img src="${data}"`));
  }
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || base.hostname).trim().slice(0, 100);
  return { html, title, finalUrl: base.origin + base.pathname, skipped: [...new Set(skipped)].slice(0, 100) };
}

const hits = new Map();
function rateLimit(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  if (list.length > 10) throw new FetchError('요청이 너무 많습니다. 1분 뒤에 다시 시도해 주세요.', 429);
}

/** 공개 서버에서는 접근 코드 또는 로그인 토큰이 있어야만 가져오기를 허용한다. */
export async function authorize(headers, { local }) {
  if (local) return;
  if (process.env.IMPORT_ACCESS_CODE) {
    const { timingSafeEqual, createHash } = await import('node:crypto');
    const hash = (v) => createHash('sha256').update(String(v || '')).digest();
    if (timingSafeEqual(hash(headers['x-miri-code']), hash(process.env.IMPORT_ACCESS_CODE))) return;
  }
  const { SUPABASE_URL: base, SUPABASE_PUBLISHABLE_KEY: key, IMPORT_ALLOWED_EMAILS: emails } = process.env;
  const authorization = headers.authorization || '';
  if (base && key && emails && authorization.startsWith('Bearer ')) {
    // 사용자 ID 헤더는 믿지 않고, 토큰을 Supabase 에 직접 확인한다.
    const response = await fetch(`${base}/auth/v1/user`, { headers: { apikey: key, authorization } }).catch(() => null);
    const user = response?.ok ? await response.json() : null;
    if (user?.email && emails.split(',').map((e) => e.trim().toLowerCase()).includes(user.email.toLowerCase())) return;
  }
  throw new FetchError('가져오기 권한이 없습니다. 서버의 접근 코드를 입력하거나 허용된 계정으로 로그인해 주세요.', 401);
}

export async function handleApi(path, { method, headers, body, ip, local }, deps = {}) {
  try {
    if (path === '/api/config' && method === 'GET') return { status: 200, data: { supabaseUrl: process.env.SUPABASE_URL || '', supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY || '' } };
    if (path !== '/api/import' && path !== '/api/check') return { status: 404, data: { error: '없는 경로입니다.' } };
    if (method !== 'POST') return { status: 405, data: { error: 'POST만 지원합니다.' } };
    // 다른 사이트가 사용자의 브라우저를 시켜 호출하지 못하게 한다.
    if (headers['x-miri-request'] !== '1' || (headers.origin && new URL(headers.origin).host !== headers.host)) throw new FetchError('허용되지 않은 요청입니다.', 403);
    rateLimit(ip);
    await authorize(headers, { local });
    if (typeof body?.url !== 'string' || body.url.length > 2000) throw new FetchError('주소를 입력해 주세요.');
    if (path === '/api/import') return { status: 200, data: await importPage(body.url, deps.fetcher) };
    const response = await (deps.fetcher || safeFetch)(body.url, { maxBytes: 2_000_000 });
    return { status: 200, data: { status: response.status, title: (/<title[^>]*>([^<]*)/i.exec(response.body.toString('utf8'))?.[1] || '').slice(0, 100) } };
  } catch (error) {
    const known = error instanceof FetchError;
    if (!known) console.error('api error:', error.message);
    return { status: known ? error.status : 500, data: { error: known ? error.message : '서버에서 처리하지 못했습니다.' } };
  }
}
