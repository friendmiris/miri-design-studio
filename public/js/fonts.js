export const fontList = [
  { family: 'Pretendard', label: '프리텐다드', files: { 400: 'Pretendard-Regular', 500: 'Pretendard-Medium', 700: 'Pretendard-Bold', 800: 'Pretendard-ExtraBold' } },
  { family: 'Black Han Sans', label: '검은고딕', files: { 400: 'black-han-sans-korean-400-normal' } },
  { family: 'Nanum Myeongjo', label: '나눔명조', files: { 400: 'nanum-myeongjo-korean-400-normal', 700: 'nanum-myeongjo-korean-700-normal' } },
  { family: 'Gowun Dodum', label: '고운돋움', files: { 400: 'gowun-dodum-korean-400-normal' } },
  { family: 'Nanum Pen Script', label: '나눔손글씨 펜', files: { 400: 'nanum-pen-script-korean-400-normal' } },
];
const fontUrl = (name) => new URL(`../vendor/fonts/${name}.woff2`, import.meta.url).href;

const nearest = (files, weight) => Object.keys(files).map(Number).sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight))[0];
/** used: Set<"글꼴|굵기">. 생략하면 전체 */
export function neededFontFiles(used) {
  const wanted = new Set();
  for (const entry of used) {
    const [family, weight] = entry.split('|');
    const font = fontList.find((f) => f.family === family) || fontList[0];
    wanted.add(font.files[nearest(font.files, Number(weight) || 400)]);
    if (font !== fontList[0]) wanted.add('Pretendard-Regular');
  }
  return wanted;
}
export function fontFaceCss(urlFor = fontUrl, wanted) {
  return fontList.flatMap((f) => Object.entries(f.files).filter(([, file]) => !wanted || wanted.has(file)).map(([weight, file]) =>
    `@font-face{font-family:"${f.family}";font-weight:${weight};font-display:swap;src:url("${urlFor(file)}") format("woff2")}`)).join('\n');
}

export function installFonts() {
  const style = document.createElement('style');
  style.textContent = fontFaceCss();
  document.head.append(style);
}

const dataCache = new Map();
export async function fontBlob(name) {
  const response = await fetch(fontUrl(name));
  if (!response.ok) throw new Error('글꼴 파일을 읽지 못했습니다.');
  return response.blob();
}
/** 내보낼 파일에 넣을 글꼴을 data URL 로 만든다. */
export async function embeddedFontCss(used) {
  const wanted = neededFontFiles(used);
  await Promise.all([...wanted].map(async (name) => {
    if (dataCache.has(name)) return;
    const blob = await fontBlob(name);
    dataCache.set(name, await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(blob); }));
  }));
  return fontFaceCss((name) => dataCache.get(name), wanted);
}
