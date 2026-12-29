import { createElement as el, createPage, createProject } from './model.js';

const text = (name, x, y, w, h, value, props = {}) => el('text', { name, x, y, w, h, text: value, ...props });
const rect = (name, x, y, w, h, fill, props = {}) => el('rect', { name, x, y, w, h, fill, ...props });
const dot = (name, x, y, size, fill, props = {}) => el('ellipse', { name, x, y, w: size, h: size, fill, ...props });

function findIdPage() {
  return createPage(794, 1123, '#1b1740', [
    dot('장식 원 1', 520, -120, 420, '#6c4dff', { opacity: 0.85 }),
    dot('장식 원 2', -150, 800, 460, '#ff6f91', { opacity: 0.8 }),
    dot('장식 점', 96, 150, 26, '#ffd166'),
    rect('배지', 70, 210, 210, 46, '#ffd166', { radius: 23 }),
    text('배지 문구', 70, 219, 210, 30, '자기이해 워크숍', { fontSize: 20, fontWeight: 700, align: 'center', color: '#1b1740' }),
    text('제목', 70, 290, 660, 240, 'Find\nyour ID', { fontSize: 118, fontWeight: 800, color: '#ffffff', lineHeight: 1.02, letterSpacing: -2 }),
    text('부제', 74, 556, 600, 90, '나를 설명하는 한 문장을\n함께 찾아봐요', { fontSize: 32, fontWeight: 500, color: '#d9d3ff', lineHeight: 1.4 }),
    el('line', { name: '구분선', x: 74, y: 700, w: 90, h: 10, strokeWidth: 5, stroke: '#ffd166' }),
    rect('안내 상자', 70, 750, 654, 190, '#ffffff', { radius: 22, shadow: true }),
    text('일시', 104, 782, 590, 40, '일시   ○월 ○일 (○) 오후 2시', { fontSize: 24, fontWeight: 700 }),
    text('장소', 104, 832, 590, 40, '장소   장소를 입력하세요', { fontSize: 24 }),
    text('대상', 104, 882, 590, 40, '대상   나를 알고 싶은 청년 누구나', { fontSize: 24 }),
    text('주최', 70, 1040, 654, 34, 'CONNECT LAB', { fontSize: 20, fontWeight: 700, align: 'right', color: '#ffffff', letterSpacing: 4 }),
  ]);
}

function cardNewsPages() {
  const base = (bg, accent, number, title, body) => createPage(1080, 1350, bg, [
    dot('장식 원', 760, -140, 460, accent, { opacity: 0.55 }),
    rect('번호 배경', 90, 110, 120, 62, accent, { radius: 31 }),
    text('번호', 90, 123, 120, 40, number, { fontSize: 30, fontWeight: 800, align: 'center', color: '#ffffff' }),
    text('제목', 90, 420, 900, 260, title, { fontSize: 100, fontFamily: 'Black Han Sans', lineHeight: 1.2 }),
    text('본문', 94, 780, 880, 200, body, { fontSize: 42, lineHeight: 1.6, color: '#4a4660' }),
    el('line', { name: '하단선', x: 90, y: 1190, w: 900, h: 8, strokeWidth: 3, stroke: accent }),
    text('계정', 90, 1225, 900, 40, '@계정이름', { fontSize: 28, fontWeight: 700, align: 'right' }),
  ]);
  return [
    base('#fff6ec', '#ff7a45', '01', '요즘 나는\n어떤 사람일까', '바쁘게 지내다 보면\n나를 돌아볼 틈이 없어요.'),
    base('#eef3ff', '#4263eb', '02', '작은 질문\n세 가지', '언제 가장 즐거웠나요?\n무엇이 마음에 남나요?\n내일은 무엇을 해 볼까요?'),
    base('#eefbf3', '#2f9e6b', '03', '함께\n이야기해요', '신청은 프로필 링크에서\n할 수 있어요.'),
  ];
}

function surveyPage() {
  const elements = [
    rect('머리 배경', 0, 0, 794, 190, '#4b3fd1'),
    dot('장식 원', 650, 40, 110, '#8f84ff', { opacity: 0.7 }),
    text('제목', 60, 55, 560, 60, '참여자 만족도 설문', { fontSize: 42, fontWeight: 800, color: '#ffffff' }),
    text('안내', 62, 125, 600, 34, '솔직한 의견이 다음 프로그램을 만듭니다.', { fontSize: 18, color: '#e4e1ff' }),
  ];
  ['프로그램 전반에 만족하셨나요?', '진행 시간은 적절했나요?', '다시 참여하고 싶으신가요?'].forEach((question, i) => {
    const y = 235 + i * 165;
    elements.push(rect(`문항 ${i + 1} 상자`, 50, y, 694, 140, '#f5f4ff', { radius: 16 }));
    elements.push(text(`문항 ${i + 1}`, 76, y + 22, 640, 34, `${i + 1}. ${question}`, { fontSize: 21, fontWeight: 700 }));
    ['매우 그렇다', '그렇다', '보통', '아니다'].forEach((label, j) => {
      elements.push(dot(`문항 ${i + 1} 선택 ${j + 1}`, 82 + j * 162, y + 82, 24, '#ffffff', { stroke: '#4b3fd1', strokeWidth: 2 }));
      elements.push(text(`문항 ${i + 1} 보기 ${j + 1}`, 114 + j * 162, y + 80, 125, 30, label, { fontSize: 17 }));
    });
  });
  elements.push(text('주관식', 60, 745, 660, 34, '4. 좋았던 점과 바라는 점을 적어 주세요.', { fontSize: 21, fontWeight: 700 }));
  elements.push(rect('주관식 상자', 50, 795, 694, 260, '#ffffff', { stroke: '#c9c5ee', strokeWidth: 2, radius: 16 }));
  return createPage(794, 1123, '#ffffff', elements);
}

export const templates = [
  { id: 'findId', label: 'Find your ID 포스터', hint: 'A4 · 요소 13개', size: 'A4', make: () => [findIdPage()] },
  { id: 'cardNews', label: '카드뉴스 3장', hint: '4:5 · 3페이지', size: 'card', make: cardNewsPages },
  { id: 'survey', label: '설문지', hint: 'A4 인쇄용', size: 'A4', make: () => [surveyPage()] },
  { id: 'blankA4', label: '빈 A4', hint: '794×1123', make: () => [createPage(794, 1123)] },
  { id: 'blankCard', label: '빈 카드뉴스', hint: '1080×1350', make: () => [createPage(1080, 1350)] },
  { id: 'blankWide', label: '빈 가로', hint: '1280×720', make: () => [createPage(1280, 720)] },
];

export const sampleWebPage = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>행사 안내</title><style>
body{margin:0;font-family:Pretendard,system-ui,sans-serif;color:#1d1b2f;background:#faf9ff}header{padding:72px 24px;text-align:center;background:linear-gradient(135deg,#4b3fd1,#ff6f91);color:#fff}
h1{font-size:clamp(32px,7vw,60px);margin:0 0 12px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;max-width:920px;margin:40px auto;padding:0 20px}
.card{background:#fff;border-radius:16px;padding:24px;box-shadow:0 8px 24px #4b3fd11f}footer{padding:40px;text-align:center;color:#777}</style></head><body>
<header><h1>Find your ID</h1><p>나를 알아가는 하루</p></header><main class="cards"><section class="card"><h2>만나기</h2><p>처음 만난 사람들과 편하게 인사를 나눠요.</p></section><section class="card"><h2>발견하기</h2><p>질문 카드로 나의 강점을 찾아봐요.</p></section><section class="card"><h2>기록하기</h2><p>오늘의 나를 한 문장으로 남겨요.</p></section></main><footer>CONNECT LAB</footer></body></html>`;

export function projectFromTemplate(templateId) {
  const template = templates.find((t) => t.id === templateId) || templates[0];
  return createProject(template.label, template.make());
}
