import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './handlers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(path.join(root, '.env'))) {
  for (const line of readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT) || 4173;
const host = process.env.HOST || '127.0.0.1';
const local = host === '127.0.0.1' || host === 'localhost';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.gz': 'application/octet-stream' };
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const securityHeaders = Object.fromEntries(config.headers[0].headers.map((h) => [h.key, h.value]));

http.createServer(async (request, response) => {
  const send = (status, body, headers = {}) => { response.writeHead(status, { ...securityHeaders, ...headers }); response.end(body); };
  try {
    // 로컬 서버는 localhost 이름으로 온 요청만 받는다(DNS rebinding 방지).
    if (local && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(request.headers.host || '')) return send(403, 'forbidden');
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const chunks = []; let size = 0;
      for await (const chunk of request) { size += chunk.length; if (size > 10_000) return send(413, '{}'); chunks.push(chunk); }
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return send(400, '{"error":"잘못된 요청입니다."}', { 'content-type': 'application/json' }); }
      const result = await handleApi(url.pathname, { method: request.method, headers: request.headers, body, ip: request.socket.remoteAddress, local });
      return send(result.status, JSON.stringify(result.data), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    }
    const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.join(publicDir, path.normalize(relative));
    if (!file.startsWith(publicDir + path.sep) || !(await stat(file)).isFile()) return send(404, 'not found');
    send(200, await readFile(file), { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  } catch (error) {
    send(error.code === 'ENOENT' ? 404 : 500, error.code === 'ENOENT' ? 'not found' : 'error');
  }
}).listen(port, host, () => console.log(`MIRI Design Studio: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
