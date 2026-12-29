import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { isPublicAddress, parseTarget, resolvePublic, safeFetch } from '../server/safeFetch.js';
import { importPage, handleApi, authorize } from '../server/handlers.js';

test('내부·특수 IP 차단', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '168.63.129.16', '::1', '::', 'fe80::1', 'fc00::1', 'fd00:ec2::254', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001::1']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
});
test('주소 규칙', () => {
  for (const bad of ['http://example.com', 'https://user:pw@example.com', 'https://example.com:8443', 'https://localhost', 'https://router.local', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'file:///etc/passwd', 'ftp://example.com']) assert.throws(() => parseTarget(bad), undefined, bad);
  assert.equal(parseTarget('https://example.com/a#b').href, 'https://example.com/a');
  assert.throws(() => parseTarget('https://other.com', ['example.com']));
  assert.ok(parseTarget('https://www.example.com', ['example.com']));
});
test('DNS 결과에 내부 주소가 하나라도 있으면 거부', async () => {
  await assert.rejects(resolvePublic('a.example.com', async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]));
});
test('리디렉션마다 다시 검증, 확인한 IP 를 연결에 전달', async () => {
  const lookup = async (host) => [{ address: host === 'evil.example.com' ? '10.0.0.5' : '93.184.216.34', family: 4 }];
  const seen = [];
  await assert.rejects(safeFetch('https://a.example.com', { lookup, transport: async (url, target) => { seen.push(target.address); return { redirect: 'https://evil.example.com/' }; } }), /내부 네트워크/);
  assert.deepEqual(seen, ['93.184.216.34']);
  await assert.rejects(safeFetch('https://a.example.com', { lookup, transport: async () => ({ redirect: 'http://a.example.com/' }) }), /https/);
  await assert.rejects(safeFetch('https://a.example.com', { lookup, transport: async () => ({ redirect: 'https://a.example.com/x' }) }), /리디렉션/);
});

const fakeSite = {
  'https://site.example.com/': ['text/html; charset=utf-8', '<html><head><title>내 사이트</title><link rel="stylesheet" href="/a.css"><script src="/x.js"></script></head><body><img src="/p.png" alt="사진"><img src="https://cdn.other.com/q.png"><h1>안녕</h1></body></html>'],
  'https://site.example.com/a.css': ['text/css', 'body{background:url(/p.png)}'],
  'https://site.example.com/p.png': ['image/png', 'PNGDATA'],
};
const fetcher = async (url) => {
  const entry = fakeSite[url];
  return entry ? { status: 200, type: entry[0], body: Buffer.from(entry[1]), url } : { status: 404, type: '', body: Buffer.alloc(0), url };
};
test('같은 호스트의 CSS·이미지만 포함하고 스크립트 제거', async () => {
  const result = await importPage('https://site.example.com/', fetcher);
  assert.equal(result.title, '내 사이트');
  assert.match(result.html, /<style>body\{background:url\("data:image\/png;base64,/);
  assert.match(result.html, /<img src="data:image\/png;base64,/);
  assert.doesNotMatch(result.html, /<script/);
  assert.deepEqual(result.skipped, ['https://cdn.other.com/q.png']);
});
test('로그인 필요 페이지는 우회하지 않음', async () => {
  await assert.rejects(importPage('https://site.example.com/', async () => ({ status: 401, type: '', body: Buffer.alloc(0) })), /우회하지 않습니다/);
});
test('API: 교차 출처·무권한 거부, 사용자 ID 헤더 불신', async () => {
  const call = (headers, extra = {}) => handleApi('/api/import', { method: 'POST', headers, body: { url: 'https://site.example.com/' }, ip: Math.random().toString(), local: false, ...extra }, { fetcher });
  assert.equal((await call({ host: 'app' })).status, 403);
  assert.equal((await call({ host: 'app', 'x-miri-request': '1', origin: 'https://attacker.example' })).status, 403);
  assert.equal((await call({ host: 'app', 'x-miri-request': '1', 'x-user-id': 'admin', 'oai-authenticated-user-email': 'me@x.com' })).status, 401);
  process.env.IMPORT_ACCESS_CODE = 'correct-code';
  assert.equal((await call({ host: 'app', 'x-miri-request': '1', 'x-miri-code': 'wrong' })).status, 401);
  assert.equal((await call({ host: 'app', 'x-miri-request': '1', 'x-miri-code': 'correct-code' })).status, 200);
  delete process.env.IMPORT_ACCESS_CODE;
  await assert.rejects(authorize({}, { local: false }));
});
test('API: 요청 횟수 제한', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await handleApi('/api/import', { method: 'POST', headers: { host: 'app', 'x-miri-request': '1' }, body: { url: 'https://site.example.com/' }, ip: 'same', local: true }, { fetcher });
  assert.equal(last.status, 429);
});
test('정적 서버: 경로 이탈 차단, Host 검사, 보안 헤더', async () => {
  const server = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: '4199' } });
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('exit', () => reject(new Error('테스트 서버를 켜지 못했습니다. 4199 포트가 사용 중인지 확인하세요.'))); });
  try {
    const http = await import('node:http');
    const get = (path, headers = {}) => new Promise((resolve) => http.get({ host: '127.0.0.1', port: 4199, path, headers }, (r) => { r.resume(); resolve(r); }));
    assert.equal((await get('/')).statusCode, 200);
    assert.match((await get('/')).headers['content-security-policy'], /script-src 'self'/);
    for (const path of ['/../server/index.js', '/%2e%2e/%2e%2e/etc/passwd', '/..%2fpackage.json', '/.env']) assert.notEqual((await get(path)).statusCode, 200, path);
    assert.equal((await get('/', { host: 'attacker.example' })).statusCode, 403);
  } finally { server.kill(); }
});
