/** SSRF 를 막는 HTTPS 가져오기. 확인한 IP 로만 연결한다. */
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';

export class FetchError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const blocked = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(address, prefix, 'ipv4');
blocked.addAddress('168.63.129.16', 'ipv4'); // 클라우드 플랫폼 내부 주소
const globalV6 = new net.BlockList(); globalV6.addSubnet('2000::', 3, 'ipv6');
const specialV6 = new net.BlockList();
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) specialV6.addSubnet(address, prefix, 'ipv6');

export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return globalV6.check(address, 'ipv6') && !specialV6.check(address, 'ipv6');
  return false;
}

export function parseTarget(value, allowedDomains = []) {
  let url;
  try { url = new URL(value); } catch { throw new FetchError('주소 형식이 올바르지 않습니다.'); }
  if (url.protocol !== 'https:') throw new FetchError('https:// 주소만 가져올 수 있습니다.');
  if (url.username || url.password) throw new FetchError('아이디·비밀번호가 들어 있는 주소는 사용할 수 없습니다.');
  if (url.port && url.port !== '443') throw new FetchError('기본 HTTPS 포트(443)만 지원합니다.');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (net.isIP(host)) { if (!isPublicAddress(host)) throw new FetchError('내부 네트워크 주소는 가져올 수 없습니다.'); }
  else if (!host.includes('.') || /(^|\.)(localhost|local|internal|home\.arpa|test|invalid)$/.test(host)) throw new FetchError('내부용 도메인은 가져올 수 없습니다.');
  if (allowedDomains.length && !allowedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))) throw new FetchError('서버에서 허용한 도메인이 아닙니다.', 403);
  url.hash = '';
  return url;
}

export async function resolvePublic(host, lookup = dns.lookup) {
  const name = host.replace(/^\[|\]$/g, '');
  if (net.isIP(name)) { if (!isPublicAddress(name)) throw new FetchError('내부 네트워크 주소는 가져올 수 없습니다.'); return { address: name, family: net.isIP(name) }; }
  let records;
  try { records = await lookup(name, { all: true, verbatim: true }); } catch { throw new FetchError('도메인을 찾을 수 없습니다.'); }
  // 하나라도 내부 주소면 거부한다(DNS rebinding 대비).
  if (!records.length || records.some((r) => !isPublicAddress(r.address))) throw new FetchError('내부 네트워크 주소로 연결되는 도메인입니다.');
  return records.find((r) => r.family === 4) || records[0];
}

function requestOnce(url, target, { maxBytes, deadline }) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: 'GET', agent: false,
      lookup: (_host, options, callback) => options.all ? callback(null, [target]) : callback(null, target.address, target.family),
      headers: { 'user-agent': 'MiriStudioImporter/1.0', accept: 'text/html,text/css,image/*;q=0.8', 'accept-encoding': 'identity' },
    });
    const timer = setTimeout(() => request.destroy(new FetchError('응답 시간이 초과됐습니다.', 504)), Math.max(1, deadline - Date.now()));
    const finish = (fn, value) => { clearTimeout(timer); fn(value); };
    request.on('socket', (socket) => socket.on('secureConnect', () => {
      // 실제 연결된 상대가 확인한 주소와 같은지 다시 본다.
      if (!isPublicAddress(socket.remoteAddress?.replace(/^::ffff:/, ''))) request.destroy(new FetchError('연결 대상 주소가 안전하지 않습니다.'));
    }));
    request.on('error', (error) => finish(reject, error instanceof FetchError ? error : new FetchError('사이트에 연결할 수 없습니다(인증서 또는 네트워크 문제).', 502)));
    request.on('response', (response) => {
      const { statusCode, headers } = response;
      if (statusCode >= 300 && statusCode < 400 && headers.location) { response.resume(); return finish(resolve, { redirect: headers.location }); }
      const chunks = []; let size = 0;
      const tooBig = () => request.destroy(new FetchError('페이지나 파일이 너무 큽니다.', 413));
      if (Number(headers['content-length']) > maxBytes) return tooBig();
      response.on('data', (chunk) => { size += chunk.length; if (size > maxBytes) tooBig(); else chunks.push(chunk); });
      response.on('end', () => {
        let body = Buffer.concat(chunks);
        try {
          const encoding = headers['content-encoding'];
          const unzip = { gzip: zlib.gunzipSync, br: zlib.brotliDecompressSync, deflate: zlib.inflateSync }[encoding];
          if (unzip) body = unzip(body, { maxOutputLength: maxBytes });
        } catch { return finish(reject, new FetchError('압축된 응답이 너무 크거나 손상됐습니다.', 413)); }
        finish(resolve, { status: statusCode, type: String(headers['content-type'] || '').toLowerCase(), body });
      });
    });
    request.end();
  });
}

/** 리디렉션마다 주소와 DNS 를 다시 검증한다. */
export async function safeFetch(value, { maxBytes = 2_000_000, timeoutMs = 10_000, allowedDomains = [], deadline, sameHost, transport = requestOnce, lookup } = {}) {
  const until = Math.min(deadline ?? Infinity, Date.now() + timeoutMs);
  let url = parseTarget(value, allowedDomains);
  for (let hop = 0; hop <= 4; hop++) {
    if (sameHost && url.hostname !== sameHost) throw new FetchError('다른 사이트의 파일은 포함하지 않습니다.');
    const target = await resolvePublic(url.hostname, lookup);
    const response = await transport(url, target, { maxBytes, deadline: until });
    if (!response.redirect) return { ...response, url: url.href };
    url = parseTarget(new URL(response.redirect, url).href, allowedDomains);
  }
  throw new FetchError('리디렉션이 너무 많습니다.');
}
