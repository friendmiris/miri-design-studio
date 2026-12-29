// 그림 한 장 → 글자 요소 + 도형 + 그림 조각 + 배경
import { loadScript, makeCanvas } from './util.js';
import { createElement, addAsset } from './model.js';
import { textColorOf } from './imageTools.js';

const vendor = (path) => new URL(`../vendor/${path}`, import.meta.url).href;
const context2d = (c) => c.getContext('2d', { willReadFrequently: true });
const scaled = (source, s) => { const c = makeCanvas(source.width * s, source.height * s); context2d(c).drawImage(source, 0, 0, c.width, c.height); return c; };
const diff = (d, i, r, g, b) => Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b);
const hex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/* ---------- 글자 ---------- */
const hangul = /[가-힣]/;
/** 한글은 글자 사이를 낱말로 끊어 읽는 일이 잦아, 간격이 좁으면 붙인다. */
function joinWords(words) {
  const heights = words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const em = heights[heights.length >> 1] || 1;
  return words.reduce((text, w, i) => {
    if (!i) return w.text;
    const prev = words[i - 1];
    const tight = /[가-힣0-9]/.test(prev.text.at(-1)) && hangul.test(w.text[0]) && w.bbox.x0 - prev.bbox.x1 < em * 0.22;
    return text + (tight ? '' : ' ') + w.text;
  }, '');
}
function toLines(data, s, minConfidence) {
  return (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).map((line) => {
    const words = line.words.filter((w) => w.confidence > minConfidence && /[\p{L}\p{N}]/u.test(w.text));
    if (!words.length) return null;
    const x = Math.min(...words.map((w) => w.bbox.x0)) / s; const y = Math.min(...words.map((w) => w.bbox.y0)) / s;
    return {
      text: joinWords(words), x, y,
      w: Math.max(...words.map((w) => w.bbox.x1)) / s - x, h: Math.max(...words.map((w) => w.bbox.y1)) / s - y,
      confidence: words.reduce((a, w) => a + w.confidence, 0) / words.length,
    };
  }).filter(Boolean);
}

/** 한 줄만 잘라 검은 글자·흰 바탕으로 맞춘 그림 */
function lineImage(canvas, box) {
  const pad = box.h * 0.15;
  const x = Math.max(0, box.x - pad); const y = Math.max(0, box.y - pad);
  const w = Math.min(canvas.width - x, box.w + pad * 2); const h = Math.min(canvas.height - y, box.h + pad * 2);
  const s = 64 / box.h;
  const out = makeCanvas(w * s + 40, h * s + 40); const context = context2d(out);
  context.fillStyle = '#fff'; context.fillRect(0, 0, out.width, out.height);
  context.drawImage(canvas, x, y, w, h, 20, 20, w * s, h * s);
  const image = context.getImageData(20, 20, Math.floor(w * s), Math.floor(h * s)); const d = image.data;
  const gray = (i) => d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
  const edge = [];
  for (let i = 0; i < image.width; i++) edge.push(gray(i * 4), gray(((image.height - 1) * image.width + i) * 4));
  const back = edge.sort((a, b) => a - b)[edge.length >> 1];
  let max = 1; for (let i = 0; i < d.length; i += 4) max = Math.max(max, Math.abs(gray(i) - back));
  for (let i = 0; i < d.length; i += 4) { const v = 255 - Math.min(255, Math.abs(gray(i) - back) / max * 300); d[i] = d[i + 1] = d[i + 2] = v; }
  context.putImageData(image, 20, 20);
  return out;
}

async function readLines(canvas, onStatus, all = false) {
  await loadScript(vendor('tesseract/tesseract.min.js'));
  const options = { workerPath: vendor('tesseract/worker.min.js'), corePath: vendor('tesseract/core'), langPath: vendor('tesseract/lang'), workerBlobURL: false };
  const worker = await window.Tesseract.createWorker(['kor', 'eng'], 1, options);
  let english;
  // 큰 제목은 줄여서 한 번 더 읽어야 잘 잡힌다.
  const long = Math.max(canvas.width, canvas.height);
  const passes = [Math.min(2, 1600 / long)];
  if (long > 800) passes.push(700 / long, 420 / long);
  const found = [];
  try {
    for (const [n, s] of passes.entries()) {
      onStatus(`글자를 찾는 중… (${n + 1}/${passes.length})`);
      const { data } = await worker.recognize(s === 1 ? canvas : scaled(canvas, s), {}, { blocks: true });
      for (const item of toLines(data, s, 30)) {
        if (item.w < 8 || item.h < 8 || item.h > canvas.height * 0.3) continue;
        const clash = found.filter((o) => overlap(o, item) > 0.3);
        if (!clash.length) found.push(item);
        else if (clash.every((o) => item.confidence > o.confidence + 12 && item.text.length >= o.text.length * 0.7)) { clash.forEach((o) => found.splice(found.indexOf(o), 1)); found.push(item); }
      }
    }
    // 찾은 줄을 하나씩 확대해 다시 읽는다.
    english = await window.Tesseract.createWorker(['eng'], 1, options);
    for (const reader of [worker, english]) await reader.setParameters({ tessedit_pageseg_mode: '7' });
    for (const [n, item] of found.entries()) {
      onStatus(`글자를 확인하는 중… (${n + 1}/${found.length})`);
      const image = lineImage(canvas, item);
      const readers = hangul.test(item.text) && item.confidence > 75 ? [worker] : [worker, english];
      for (const reader of readers) {
        const { data } = await reader.recognize(image, {}, { blocks: true });
        const [again] = toLines(data, 1, 30);
        if (again && again.confidence > item.confidence + 2 && again.text.length >= item.text.length * 0.6) Object.assign(item, { text: again.text, confidence: again.confidence });
      }
    }
  } finally { await worker.terminate(); await english?.terminate(); }
  // 확실하지 않은 것은 글자로 바꾸지 않고 그림 조각으로 남긴다.
  // 원본을 그대로 두는 방식에서는 누르기 전까지 보이지 않으므로 추측도 남긴다.
  if (all) return found.filter((item) => {
    const chars = [...item.text.replace(/\s/g, '')]; const letters = chars.filter((c) => /[\p{L}\p{N}]/u.test(c));
    return item.confidence >= 60 && letters.length >= 2 && letters.length >= chars.length * 0.7 && (letters.length < 3 || new Set(letters).size > 2);
  });
  return found.filter((item) => {
    const length = item.text.replace(/\s/g, '').length;
    if (length < 2 && /[a-z]/i.test(item.text)) return false;
    return item.confidence >= (length <= 2 && !hangul.test(item.text) ? 85 : 62);
  });
}
/* ---------- 조각으로 남은 글자 다시 읽기 ---------- */
/** 투명 배경 조각들을 흰 바탕의 검은 글씨 한 덩어리로 만든다. */
function inkImage(parts, box) {
  const s = 72 / box.h;
  const out = makeCanvas(box.w * s + 60, box.h * s + 60); const context = context2d(out);
  for (const part of parts) context.drawImage(part.canvas, 30 + (part.x - box.x) * s, 30 + (part.y - box.y) * s, part.w * s, part.h * s);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#000'; context.fillRect(0, 0, out.width, out.height);
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#fff'; context.fillRect(0, 0, out.width, out.height);
  return out;
}

async function openReaders() {
  await loadScript(vendor('tesseract/tesseract.min.js'));
  const options = { workerPath: vendor('tesseract/worker.min.js'), corePath: vendor('tesseract/core'), langPath: vendor('tesseract/lang'), workerBlobURL: false };
  const readers = [await window.Tesseract.createWorker(['eng'], 1, options), await window.Tesseract.createWorker(['kor', 'eng'], 1, options)];
  return {
    async read(image, mode) {
      let best = { text: '', confidence: 0 };
      for (const reader of readers) {
        await reader.setParameters({ tessedit_pageseg_mode: mode });
        const { data } = await reader.recognize(image, {}, { blocks: true });
        const [line] = toLines(data, 1, 0);
        if (line && line.confidence > best.confidence) best = line;
      }
      return best;
    },
    close: () => Promise.all(readers.map((r) => r.terminate())),
  };
}

/** 같은 줄에 나란히 놓인 비슷한 색·크기의 조각끼리 묶는다. */
function groupLetters(items) {
  const groups = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const group = groups.find((g) => {
      const overlapY = Math.min(g.y + g.h, item.y + item.h) - Math.max(g.y, item.y);
      return overlapY > Math.min(g.h, item.h) * 0.55 && Math.max(g.h, item.h) < Math.min(g.h, item.h) * 1.9
        && item.x - (g.x + g.w) < Math.max(g.h, item.h) * 0.7 && diff(item.color, 0, ...g.color) < 100;
    });
    if (!group) { groups.push({ x: item.x, y: item.y, w: item.w, h: item.h, color: item.color, parts: [item] }); continue; }
    const x = Math.min(group.x, item.x); const y = Math.min(group.y, item.y);
    Object.assign(group, { w: Math.max(group.x + group.w, item.x + item.w) - x, h: Math.max(group.y + group.h, item.y + item.h) - y, x, y });
    group.parts.push(item);
  }
  return groups;
}

/** 첫 번째 읽기에서 놓친 글자: 떨어진 조각을 모아 다시 읽는다. */
async function readFragments(items, onStatus) {
  const groups = groupLetters(items).filter((g) => g.h >= 14 && g.w < g.h * 16).slice(0, 40);
  if (!groups.length) return [];
  const readers = await openReaders();
  const found = [];
  try {
    for (const [n, group] of groups.entries()) {
      onStatus(`남은 글자를 읽는 중… (${n + 1}/${groups.length})`);
      const single = group.parts.length === 1 && group.w < group.h * 1.3;
      const { text, confidence } = await readers.read(inkImage(group.parts, group), single ? '10' : '7');
      const clean = text.trim(); const length = clean.replace(/\s/g, '').length;
      if (!/[A-Za-z0-9가-힣]/.test(clean)) continue;
      const enough = single ? length === 1 && confidence >= 85 : confidence >= 55 && length >= group.parts.length * 0.6 && length <= group.parts.length * 4;
      if (enough) found.push({ ...group, text: clean });
    }
  } finally { await readers.close(); }
  return found;
}

function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x); const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
}

/* ---------- 빈 곳 메우기 ---------- */
/** known 이 0 인 픽셀을 주변 색으로 부드럽게 채운다(피라미드 방식). */
export function fillHoles(data, known, w, h) {
  const levels = [{ w, h, c: new Float32Array(w * h * 3), k: Float32Array.from(known) }];
  for (let i = 0; i < w * h; i++) if (known[i]) for (let n = 0; n < 3; n++) levels[0].c[i * 3 + n] = data[i * 4 + n];
  while (levels.at(-1).w > 1 || levels.at(-1).h > 1) {
    const p = levels.at(-1); const nw = Math.ceil(p.w / 2); const nh = Math.ceil(p.h / 2);
    const next = { w: nw, h: nh, c: new Float32Array(nw * nh * 3), k: new Float32Array(nw * nh) };
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x; if (!p.k[i]) continue;
      const j = (y >> 1) * nw + (x >> 1); next.k[j] += 1; for (let n = 0; n < 3; n++) next.c[j * 3 + n] += p.c[i * 3 + n];
    }
    for (let j = 0; j < nw * nh; j++) if (next.k[j]) { for (let n = 0; n < 3; n++) next.c[j * 3 + n] /= next.k[j]; next.k[j] = 1; }
    levels.push(next);
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l]; const up = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x; if (p.k[i]) continue;
      const fx = Math.max(0, Math.min(up.w - 1, x / 2 - 0.25)); const fy = Math.max(0, Math.min(up.h - 1, y / 2 - 0.25));
      const x0 = fx | 0; const y0 = fy | 0; const x1 = Math.min(up.w - 1, x0 + 1); const y1 = Math.min(up.h - 1, y0 + 1);
      const ax = fx - x0; const ay = fy - y0;
      for (let n = 0; n < 3; n++) p.c[i * 3 + n] = (up.c[(y0 * up.w + x0) * 3 + n] * (1 - ax) + up.c[(y0 * up.w + x1) * 3 + n] * ax) * (1 - ay) + (up.c[(y1 * up.w + x0) * 3 + n] * (1 - ax) + up.c[(y1 * up.w + x1) * 3 + n] * ax) * ay;
    }
  }
  for (let i = 0; i < w * h; i++) if (!known[i]) { for (let n = 0; n < 3; n++) data[i * 4 + n] = levels[0].c[i * 3 + n]; data[i * 4 + 3] = 255; }
}
function dilate(mask, w, h, times) {
  for (let t = 0; t < times; t++) {
    const src = mask.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!src[i] && ((x > 0 && src[i - 1]) || (x < w - 1 && src[i + 1]) || (y > 0 && src[i - w]) || (y < h - 1 && src[i + w]))) mask[i] = 1;
    }
  }
  return mask;
}

/** 글자 획만 지우고 뒤의 배경을 살린다. 굵기 판단용 획 비율을 돌려준다. */
export function eraseText(canvas, box) {
  const pad = Math.max(4, Math.round(box.h * 0.18));
  const x = Math.max(0, Math.floor(box.x - pad)); const y = Math.max(0, Math.floor(box.y - pad));
  const w = Math.min(canvas.width - x, Math.ceil(box.w + pad * 2)); const h = Math.min(canvas.height - y, Math.ceil(box.h + pad * 2));
  if (w < 2 || h < 2) return 0;
  const context = context2d(canvas); const image = context.getImageData(x, y, w, h); const d = image.data;
  const edge = [[], [], []];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (i < 2 || j < 2 || i >= w - 2 || j >= h - 2) for (let n = 0; n < 3; n++) edge[n].push(d[(j * w + i) * 4 + n]);
  const back = edge.map((list) => list.sort((a, b) => a - b)[list.length >> 1]);
  const mask = new Uint8Array(w * h); let ink = 0;
  for (let i = 0; i < w * h; i++) if (diff(d, i * 4, ...back) > 45) { mask[i] = 1; ink++; }
  dilate(mask, w, h, Math.max(2, Math.round(box.h / 22)));
  fillHoles(d, mask.map((v) => 1 - v), w, h);
  context.putImageData(image, x, y);
  return ink / (box.w * box.h);
}

/* ---------- 도형·그림 분리 ---------- */
function components(w, h, test, join) {
  const seen = new Uint8Array(w * h); const list = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !test(start)) continue;
    const pixels = [start]; seen[start] = 1;
    for (let q = 0; q < pixels.length; q++) {
      const i = pixels[q]; const x = i % w; const y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && !seen[j] && test(j) && (!join || join(i, j))) { seen[j] = 1; pixels.push(j); }
      }
    }
    let x0 = w; let y0 = h; let x1 = 0; let y1 = 0;
    for (const i of pixels) { const x = i % w; const y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    list.push({ pixels, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return list;
}
const meanColor = (d, pixels) => { const sum = [0, 0, 0]; for (const i of pixels) for (let n = 0; n < 3; n++) sum[n] += d[i * 4 + n]; return sum.map((v) => v / pixels.length); };

/** 색이 잘게 바뀌는 넓은 영역 = 사진 */
function photoRects(d, w, h) {
  const size = 8; const bw = Math.floor(w / size); const bh = Math.floor(h / size);
  const busy = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const colors = new Set();
    for (let y = by * size; y < (by + 1) * size; y++) for (let x = bx * size; x < (bx + 1) * size; x++) { const i = (y * w + x) * 4; colors.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); }
    busy[by * bw + bx] = colors.size > 9 ? 1 : 0;
  }
  return components(bw, bh, (i) => busy[i]).filter((c) => c.pixels.length * size * size > w * h * 0.02 && c.pixels.length > c.w * c.h * 0.5 && c.w > 3 && c.h > 3)
    .map((c) => ({ x: c.x * size, y: c.y * size, w: Math.min(w - c.x * size, c.w * size), h: Math.min(h - c.y * size, c.h * size) }));
}

function segment(canvas) {
  const s = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
  const small = scaled(canvas, s); const w = small.width; const h = small.height;
  const d = context2d(small).getImageData(0, 0, w, h).data;
  const owner = new Int32Array(w * h).fill(-1); // -1 미정, 0 배경, 1.. 조각
  const photos = photoRects(d, w, h).filter((r) => r.w * r.h < w * h * 0.85);
  const wholePhoto = photoRects(d, w, h).some((r) => r.w * r.h >= w * h * 0.85);
  if (wholePhoto) return { s, w, h, pieces: [], back: null };
  const pieces = [];
  for (const r of photos) {
    pieces.push({ ...r, photo: true, area: r.w * r.h });
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) owner[y * w + x] = pieces.length;
  }
  const flats = components(w, h, (i) => owner[i] < 0, (i, j) => diff(d, j * 4, d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 14);
  const onEdge = (c) => c.x === 0 || c.y === 0 || c.x + c.w === w || c.y + c.h === h;
  const minBig = Math.max(150, w * h * 0.004);
  const main = flats.filter(onEdge).sort((a, b) => b.pixels.length - a.pixels.length)[0] || flats.sort((a, b) => b.pixels.length - a.pixels.length)[0];
  if (!main) return { s, w, h, pieces, back: null };
  const back = meanColor(d, main.pixels);
  const big = [];
  for (const c of flats) {
    const color = meanColor(d, c.pixels);
    const isBack = c === main || (onEdge(c) && c.pixels.length >= minBig && Math.abs(color[0] - back[0]) + Math.abs(color[1] - back[1]) + Math.abs(color[2] - back[2]) < 24);
    if (isBack) for (const i of c.pixels) owner[i] = 0;
    else if (c.pixels.length >= minBig && c.pixels.length > c.w * c.h * 0.12) big.push({ ...c, color });
  }
  for (const c of big) { pieces.push({ ...c }); for (const i of c.pixels) owner[i] = pieces.length; }
  // 남은 픽셀(아이콘, 작은 장식, 인식하지 못한 글자)
  const rest = dilate(Uint8Array.from(owner, (v) => (v < 0 ? 1 : 0)), w, h, 2);
  const nearSolid = (i) => { const x = i % w; const y = (i / w) | 0; return [[-2, 0], [2, 0], [0, -2], [0, 2]].some(([dx, dy]) => { const nx = x + dx; const ny = y + dy; return nx >= 0 && ny >= 0 && nx < w && ny < h && owner[ny * w + nx] >= 0; }); };
  let clusters = components(w, h, (i) => rest[i]).map((c) => {
    const pixels = c.pixels.filter((i) => owner[i] < 0);
    return pixels.length ? { ...c, pixels, color: meanColor(d, pixels) } : null;
  }).filter((c) => c && c.pixels.length >= 14 && c.w > 4 && c.h > 4
    // 도형 가장자리의 흐린 테두리는 조각이 아니다.
    && c.pixels.filter(nearSolid).length < c.pixels.length * 0.92);
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < clusters.length && !merged; a++) for (let b = a + 1; b < clusters.length; b++) {
      const p = clusters[a]; const q = clusters[b];
      const tall = Math.min(p.h, q.h); const gap = Math.max(p.x, q.x) - Math.min(p.x + p.w, q.x + q.w);
      const lined = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > tall * 0.6;
      if (lined && gap < tall * 0.6 && Math.max(p.h, q.h) < h * 0.25 && Math.abs(p.color[0] - q.color[0]) + Math.abs(p.color[1] - q.color[1]) + Math.abs(p.color[2] - q.color[2]) < 70) {
        const x = Math.min(p.x, q.x); const y = Math.min(p.y, q.y);
        clusters[a] = { pixels: p.pixels.concat(q.pixels), color: p.color, x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y };
        clusters.splice(b, 1); merged = true; break;
      }
    }
  }
  clusters = clusters.sort((a, b) => b.pixels.length - a.pixels.length).slice(0, 90);
  for (const c of clusters) { pieces.push({ ...c, small: true }); for (const i of c.pixels) owner[i] = pieces.length; }
  return { s, w, h, pieces, owner, back, d };
}

/** 조각 하나의 마스크(빈 구멍 중 다른 것이 올라간 곳은 채움) */
function pieceMask(seg, index) {
  const piece = seg.pieces[index]; const { w, owner } = seg;
  const bw = piece.w; const bh = piece.h;
  const core = new Uint8Array(bw * bh);
  for (const i of piece.pixels) core[((i / w | 0) - piece.y) * bw + (i % w) - piece.x] = 1;
  const filled = core.slice();
  if (!piece.small) {
    for (const hole of components(bw, bh, (i) => !core[i])) {
      if (hole.x === 0 || hole.y === 0 || hole.x + hole.w === bw || hole.y + hole.h === bh) continue;
      const onTop = hole.pixels.filter((i) => owner[(piece.y + (i / bw | 0)) * w + piece.x + (i % bw)] !== 0).length;
      if (onTop > hole.pixels.length * 0.3 || hole.pixels.length < 40) for (const i of hole.pixels) filled[i] = 1;
    }
  }
  return { core, filled, area: filled.reduce((a, v) => a + v, 0) };
}

/** 단색 사각형·둥근 사각형·원은 색을 바꿀 수 있는 도형 요소로 만든다. */
function asShape(seg, piece, mask, s) {
  if (piece.small || mask.area < 400) return null;
  const { d } = seg;
  let off = 0; for (const i of piece.pixels) if (diff(d, i * 4, ...piece.color) > 18) off++;
  if (off > piece.pixels.length * 0.05) return null;
  const bw = piece.w; const bh = piece.h; const ratio = mask.area / (bw * bh);
  const base = { x: Math.round(piece.x / s), y: Math.round(piece.y / s), w: Math.round(bw / s), h: Math.round(bh / s), fill: hex(piece.color) };
  if (ratio > 0.71 && ratio < 0.83) {
    let same = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const inside = ((x + 0.5) / bw * 2 - 1) ** 2 + ((y + 0.5) / bh * 2 - 1) ** 2 <= 1; if (inside === !!mask.filled[y * bw + x]) same++; }
    if (same > bw * bh * 0.95) return createElement('ellipse', { ...base, name: '원' });
  }
  if (ratio > 0.93) {
    let corner = 0; while (corner < Math.min(bw, bh) / 2 && !mask.filled[corner * bw + corner]) corner++;
    return createElement('rect', { ...base, name: '사각형', radius: Math.round(corner * 3.4 / s) });
  }
  return null;
}

/** 조각을 투명 배경 PNG 로 오린다. */
function cutout(canvas, seg, piece, mask) {
  const { s, back } = seg;
  const x = Math.max(0, Math.floor((piece.x - 1) / s)); const y = Math.max(0, Math.floor((piece.y - 1) / s));
  const w = Math.min(canvas.width - x, Math.ceil((piece.w + 2) / s)); const h = Math.min(canvas.height - y, Math.ceil((piece.h + 2) / s));
  const out = makeCanvas(w, h); const context = context2d(out);
  context.drawImage(canvas, x, y, w, h, 0, 0, w, h);
  if (piece.photo) return { out, x, y, w, h };
  const image = context.getImageData(0, 0, w, h); const d = image.data;
  const ring = dilate(Uint8Array.from(mask.filled), piece.w, piece.h, 1);
  const known = new Uint8Array(w * h).fill(1); const alpha = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const mx = Math.floor((x + i) * s) - piece.x; const my = Math.floor((y + j) * s) - piece.y;
    if (mx < -1 || my < -1 || mx > piece.w || my > piece.h) continue;
    const cx = Math.min(piece.w - 1, Math.max(0, mx)); const cy = Math.min(piece.h - 1, Math.max(0, my));
    const m = cy * piece.w + cx; const n = j * w + i;
    const inBox = mx === cx && my === cy;
    if (inBox && mask.core[m]) alpha[n] = 255;
    else if (inBox && mask.filled[m]) { alpha[n] = 255; known[n] = 0; }
    else if (ring[m] && diff(d, n * 4, ...back) > 30) alpha[n] = 255;
  }
  if (known.includes(0)) fillHoles(d, known.map((v, n) => (v && alpha[n] ? 1 : 0)), w, h);
  for (let n = 0; n < w * h; n++) d[n * 4 + 3] = alpha[n];
  context.putImageData(image, 0, 0);
  return { out, x, y, w, h };
}

function textElement(measure, box, text, color, weight, factor) {
  measure.font = `${weight} 100px Pretendard`;
  const unit = measure.measureText(text).width / 100;
  const fontSize = Math.max(8, Math.min(box.h * 1.3, Math.max(box.h * 0.8, box.w / unit)));
  return createElement('text', {
    name: text.slice(0, 16), text, color, fontWeight: weight, fontSize: Math.round(fontSize * factor * 10) / 10, lineHeight: 1.25,
    x: Math.round(box.x * factor), y: Math.round((box.y + box.h / 2 - fontSize * 0.625) * factor),
    w: Math.ceil((Math.max(box.w, unit * fontSize) + fontSize * 0.2) * factor), h: Math.ceil(fontSize * 1.25 * factor),
  });
}

/**
 * canvas 의 모든 것을 요소로 바꿔 { bg, elements } 를 돌려준다.
 * 좌표는 canvas 픽셀 × factor.
 */
export async function decompose(project, canvas, { ocr = true, factor = 1, onStatus = () => {} } = {}) {
  // 무늬·장식·사진이 많은 디자인은 자동으로 뜯으면 망가진다. 원본을 두고 누른 곳만 뗀다.
  const probe = segment(canvas);
  if (!probe.back || probe.pieces.length > 30) return keepOriginal(project, canvas, { ocr, factor, onStatus });
  let lines = [];
  if (ocr) {
    try {
      lines = await readLines(canvas, onStatus);
      // 사진 위의 얼룩을 글자로 읽는 일을 막는다.
      const s = Math.min(1, 900 / Math.max(canvas.width, canvas.height)); const small = scaled(canvas, s);
      const photos = photoRects(context2d(small).getImageData(0, 0, small.width, small.height).data, small.width, small.height).filter((r) => r.w * r.h < small.width * small.height * 0.85);
      lines = lines.filter((l) => l.confidence >= 80 || !photos.some((r) => (l.x + l.w / 2) * s > r.x && (l.x + l.w / 2) * s < r.x + r.w && (l.y + l.h / 2) * s > r.y && (l.y + l.h / 2) * s < r.y + r.h));
    }
    catch (error) { console.error(error); onStatus('글자를 읽지 못해 그림 조각으로만 나눕니다.'); }
  }
  onStatus('그림과 도형을 나누는 중…');
  await new Promise((r) => setTimeout(r, 30));
  const work = makeCanvas(canvas.width, canvas.height); context2d(work).drawImage(canvas, 0, 0);
  const measure = context2d(makeCanvas(1, 1));
  const texts = lines.sort((a, b) => a.y - b.y || a.x - b.x).map((line) => {
    const color = textColorOf(canvas, line);
    const weight = eraseText(work, line) > 0.3 ? 700 : 400;
    return textElement(measure, line, line.text, color, weight, factor);
  });

  const seg = segment(work);
  const shapes = [];
  const taken = new Uint8Array(seg.w * seg.h);
  const fragments = [];
  seg.pieces.forEach((piece, index) => {
    let fragment = null;
    const mask = piece.photo ? null : pieceMask(seg, index);
    const area = piece.photo ? piece.area : mask.area;
    let element = mask ? asShape(seg, piece, mask, seg.s) : null;
    if (!element) {
      const cut = cutout(work, seg, piece, mask);
      if (!piece.photo && piece.h < seg.h * 0.35) fragment = { canvas: cut.out, x: cut.x, y: cut.y, w: cut.w, h: cut.h, color: piece.color };
      element = createElement('image', { name: piece.photo ? '사진' : '그림 조각', x: cut.x, y: cut.y, w: cut.w, h: cut.h, fit: 'fill', assetId: addAsset(project, cut.out.toDataURL('image/png')) });
    }
    Object.assign(element, { x: Math.round(element.x * factor), y: Math.round(element.y * factor), w: Math.round(element.w * factor), h: Math.round(element.h * factor), radius: Math.round((element.radius || 0) * factor) });
    shapes.push({ element, area, small: !!piece.small });
    if (fragment) fragments.push({ ...fragment, element });
    for (let j = 0; j < piece.h; j++) for (let i = 0; i < piece.w; i++) if (!mask || mask.filled[j * piece.w + i]) taken[(piece.y + j) * seg.w + piece.x + i] = 1;
  });
  shapes.sort((a, b) => a.small - b.small || b.area - a.area);
  if (ocr) {
    try {
      for (const group of await readFragments(fragments, onStatus)) {
        const used = new Set(group.parts.map((p) => p.element));
        for (let i = shapes.length - 1; i >= 0; i--) if (used.has(shapes[i].element)) shapes.splice(i, 1);
        texts.push(textElement(measure, group, group.text, hex(group.color), 700, factor));
      }
    } catch (error) { console.error(error); }
  }

  // 배경: 조각이 있던 자리를 메운다. 단색이면 페이지 색으로만 둔다.
  const elements = [];
  let bg = seg.back ? hex(seg.back) : '#ffffff';
  const context = context2d(work); const image = context.getImageData(0, 0, work.width, work.height); const d = image.data;
  dilate(taken, seg.w, seg.h, 2);
  const known = new Uint8Array(work.width * work.height);
  let off = 0; let count = 0;
  for (let y = 0; y < work.height; y++) for (let x = 0; x < work.width; x++) {
    const i = y * work.width + x;
    known[i] = taken[Math.min(seg.h - 1, (y * seg.s) | 0) * seg.w + Math.min(seg.w - 1, (x * seg.s) | 0)] ? 0 : 1;
    if (known[i] && seg.back) { count++; if (diff(d, i * 4, ...seg.back) > 14) off++; }
  }
  if (!seg.back || off > count * 0.01) {
    fillHoles(d, known, work.width, work.height);
    context.putImageData(image, 0, 0);
    elements.push(createElement('image', { name: '배경', x: 0, y: 0, w: Math.round(work.width * factor), h: Math.round(work.height * factor), fit: 'fill', locked: true, assetId: addAsset(project, work.toDataURL('image/png')) }));
  }
  elements.push(...shapes.map((s) => s.element), ...texts);
  return { bg, elements };
}

async function keepOriginal(project, canvas, { ocr, factor, onStatus }) {
  let lines = [];
  if (ocr) {
    try { lines = await readLines(canvas, onStatus, true); }
    catch (error) { console.error(error); }
  }
  const measure = context2d(makeCanvas(1, 1));
  const full = { x: 0, y: 0, w: Math.round(canvas.width * factor), h: Math.round(canvas.height * factor) };
  const back = createElement('image', { ...full, name: '배경', fit: 'fill', locked: true, assetId: addAsset(project, canvas.toDataURL('image/png')) });
  const texts = lines.sort((a, b) => a.y - b.y || a.x - b.x).map((line) => {
    const element = textElement(measure, line, line.text, textColorOf(canvas, line), 700, factor);
    element.pending = { x: line.x * factor, y: line.y * factor, w: line.w * factor, h: line.h * factor };
    return element;
  });
  return { bg: '#ffffff', elements: [back, ...texts], keptOriginal: true };
}

/** 그림 조각 안의 글자를 읽는다. 확실하지 않아도 추측을 돌려줘 사용자가 고치게 한다. */
export async function readPieceText(canvas) {
  const readers = await openReaders();
  try {
    const whole = { canvas, x: 0, y: 0, w: canvas.width, h: canvas.height };
    const mode = canvas.width < canvas.height * 1.3 ? '10' : canvas.width > canvas.height * 2.5 ? '7' : '6';
    const { text, confidence } = await readers.read(inkImage([whole], whole), mode);
    return confidence >= 30 ? text.trim() : '';
  } finally { await readers.close(); }
}
