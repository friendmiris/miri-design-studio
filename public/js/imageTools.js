import { makeCanvas } from './util.js';

/** 마스크 영역을 바깥 색에서 안쪽으로 번져 가며 채운다(단색·그라데이션 배경에 적합). */
export function inpaint(canvas, rects, pad = 3) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  for (const rect of rects) {
    const margin = 14;
    const x0 = Math.max(0, Math.floor(rect.x - pad)); const y0 = Math.max(0, Math.floor(rect.y - pad));
    const x1 = Math.min(width, Math.ceil(rect.x + rect.w + pad)); const y1 = Math.min(height, Math.ceil(rect.y + rect.h + pad));
    if (x1 <= x0 || y1 <= y0) continue;
    const bx = Math.max(0, x0 - margin); const by = Math.max(0, y0 - margin);
    const bw = Math.min(width, x1 + margin) - bx; const bh = Math.min(height, y1 + margin) - by;
    const image = context.getImageData(bx, by, bw, bh);
    const data = image.data;
    const known = new Uint8Array(bw * bh).fill(1);
    let queue = [];
    for (let y = y0 - by; y < y1 - by; y++) for (let x = x0 - bx; x < x1 - bx; x++) { known[y * bw + x] = 0; queue.push(y * bw + x); }
    const masked = queue.slice();
    const neighbors = (i) => { const x = i % bw; const y = (i / bw) | 0; const out = []; if (x > 0) out.push(i - 1); if (x < bw - 1) out.push(i + 1); if (y > 0) out.push(i - bw); if (y < bh - 1) out.push(i + bw); return out; };
    while (queue.length) {
      const ready = []; const later = [];
      for (const i of queue) {
        const sum = [0, 0, 0, 0]; let count = 0;
        for (const j of neighbors(i)) if (known[j]) { for (let c = 0; c < 4; c++) sum[c] += data[j * 4 + c]; count++; }
        if (count) ready.push([i, sum.map((v) => v / count)]); else later.push(i);
      }
      if (!ready.length) break;
      for (const [i, color] of ready) { data.set(color, i * 4); known[i] = 1; }
      queue = later;
    }
    for (let pass = 0; pass < 40; pass++) for (const i of masked) {
      const near = neighbors(i);
      for (let c = 0; c < 3; c++) data[i * 4 + c] = near.reduce((s, j) => s + data[j * 4 + c], 0) / near.length;
    }
    context.putImageData(image, bx, by);
  }
  return canvas;
}

export function crop(source, rect) {
  const canvas = makeCanvas(rect.w, rect.h);
  canvas.getContext('2d').drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function copyCanvas(source) {
  const canvas = makeCanvas(source.width, source.height);
  canvas.getContext('2d').drawImage(source, 0, 0);
  return canvas;
}

export function mosaic(canvas, x, y, radius, block = 14) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  for (let by = Math.floor((y - radius) / block) * block; by < y + radius; by += block) {
    for (let bx = Math.floor((x - radius) / block) * block; bx < x + radius; bx += block) {
      const sx = Math.max(0, bx); const sy = Math.max(0, by);
      const w = Math.min(canvas.width - sx, block); const hh = Math.min(canvas.height - sy, block);
      if (w <= 0 || hh <= 0) continue;
      const data = context.getImageData(sx, sy, w, hh).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
      context.fillStyle = `rgb(${sum.map((v) => Math.round(v / (data.length / 4))).join(',')})`;
      context.fillRect(sx, sy, w, hh);
    }
  }
}

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** 영역 테두리의 중앙값을 배경색, 그것과 가장 다른 픽셀들의 평균을 글자색으로 추정 */
export function textColorOf(canvas, rect) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const x = Math.max(0, Math.floor(rect.x)); const y = Math.max(0, Math.floor(rect.y));
  const w = Math.max(1, Math.min(canvas.width - x, Math.ceil(rect.w))); const hh = Math.max(1, Math.min(canvas.height - y, Math.ceil(rect.h)));
  const data = context.getImageData(x, y, w, hh).data;
  const border = [[], [], []];
  for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) if (i === 0 || j === 0 || i === w - 1 || j === hh - 1) for (let c = 0; c < 3; c++) border[c].push(data[(j * w + i) * 4 + c]);
  const back = border.map((list) => list.sort((a, b) => a - b)[list.length >> 1]);
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) pixels.push([Math.abs(data[i] - back[0]) + Math.abs(data[i + 1] - back[1]) + Math.abs(data[i + 2] - back[2]), i]);
  pixels.sort((a, b) => b[0] - a[0]);
  const top = pixels.slice(0, Math.max(1, Math.round(pixels.length * 0.08)));
  return hex(...[0, 1, 2].map((c) => top.reduce((s, [, i]) => s + data[i + c], 0) / top.length));
}

/** 배경색과 다른 덩어리를 찾아 이미지 요소 후보로 만든다. */
export function findRegions(canvas, excluded = []) {
  const scale = Math.min(1, 360 / Math.max(canvas.width, canvas.height));
  const small = makeCanvas(canvas.width * scale, canvas.height * scale);
  const context = small.getContext('2d', { willReadFrequently: true });
  context.drawImage(canvas, 0, 0, small.width, small.height);
  const { width: w, height: hh } = small;
  const data = context.getImageData(0, 0, w, hh).data;
  const edge = [[], [], []];
  for (let x = 0; x < w; x++) for (const y of [0, hh - 1]) for (let c = 0; c < 3; c++) edge[c].push(data[(y * w + x) * 4 + c]);
  for (let y = 0; y < hh; y++) for (const x of [0, w - 1]) for (let c = 0; c < 3; c++) edge[c].push(data[(y * w + x) * 4 + c]);
  const back = edge.map((list) => list.sort((a, b) => a - b)[list.length >> 1]);
  const mask = new Uint8Array(w * hh);
  for (let i = 0; i < w * hh; i++) mask[i] = Math.abs(data[i * 4] - back[0]) + Math.abs(data[i * 4 + 1] - back[1]) + Math.abs(data[i * 4 + 2] - back[2]) > 48 ? 1 : 0;
  for (const rect of excluded) for (let y = Math.max(0, Math.floor(rect.y * scale) - 2); y < Math.min(hh, (rect.y + rect.h) * scale + 2); y++) for (let x = Math.max(0, Math.floor(rect.x * scale) - 2); x < Math.min(w, (rect.x + rect.w) * scale + 2); x++) mask[y * w + x] = 0;
  const found = [];
  for (let start = 0; start < w * hh; start++) {
    if (mask[start] !== 1) continue;
    const stack = [start]; mask[start] = 2;
    let minX = w; let minY = hh; let maxX = 0; let maxY = 0; let count = 0;
    while (stack.length) {
      const i = stack.pop(); const x = i % w; const y = (i / w) | 0; count++;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx; const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < hh && mask[ny * w + nx] === 1) { mask[ny * w + nx] = 2; stack.push(ny * w + nx); }
      }
    }
    const boxW = maxX - minX + 1; const boxH = maxY - minY + 1;
    if (count < 40 || boxW < 6 || boxH < 6 || (boxW > w * 0.95 && boxH > hh * 0.95)) continue;
    found.push({ x: minX / scale, y: minY / scale, w: boxW / scale, h: boxH / scale, area: count });
  }
  return found.sort((a, b) => b.area - a.area).slice(0, 20);
}
