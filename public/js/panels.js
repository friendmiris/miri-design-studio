import { h, $, uid, clone, toast, openModal, readFile, formatBytes } from './util.js';
import { createElement, createPage, createProject, addAsset, validateProject, duplicateElements } from './model.js';
import { templates, projectFromTemplate, sampleWebPage } from './templates.js';
import { state, emit, commit, currentPage, openProject, flushSave, checkpoint } from './state.js';
import { listProjects, getProject, deleteProject, saveProject, listCopies, restoreCopy } from './storage.js';
import { addElement, selectElement } from './canvasEditor.js';
import { web, webActions, selectWeb } from './webEditor.js';
import { pickImage } from './properties.js';
import { importImageFile } from './importImage.js';
import { importPdfFile } from './importPdf.js';
import { importHtmlFile, pasteHtmlDialog, fetchSite, htmlProject, snapshotCode, webToCanvas } from './importHtml.js';
import { copyText, runExport } from './exporters.js';
import { privacyScan } from './deploy.js';
import { cloudState, signIn, signOut, syncNow, showCloudList } from './cloudPanel.js';

export const tabs = [
  ['projects', '▤', '작업물'], ['templates', '▦', '템플릿'], ['elements', '◇', '요소'], ['layers', '≣', '레이어'],
  ['pages', '❐', '페이지'], ['website', '⌘', '웹·파일'], ['deploy', '⇪', '배포'],
];
export const ui = { tab: 'projects' };

const button = (label, onclick, attrs = {}) => h('button', { onclick, ...attrs }, label);
const heading = (title, hint) => [h('h2', {}, title), h('p', { class: 'hint' }, hint)];
const big = (title, sub, onclick, attrs = {}) => h('button', { onclick, ...attrs }, title, h('small', {}, sub));

export async function switchTo(project) {
  await flushSave();
  openProject(project);
}
/** 새 작업물은 항상 새 id 로 저장하므로 기존 것을 덮어쓰지 않는다. */
export async function createAndOpen(project) {
  await flushSave();
  const { project: saved } = await saveProject(project);
  openProject(saved);
  ui.tab = project.type === 'web' ? 'website' : 'layers';
  emit('all');
}

export function chooseFile(accept, handler) {
  const input = $('#fileInput');
  input.accept = accept;
  input.value = '';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 40 * 1048576) return toast('40MB 이하 파일만 가져올 수 있습니다.', 'error');
    try { await handler(file, createAndOpen); } catch (error) { console.error(error); toast(`가져오지 못했습니다: ${error.message || error}`, 'error'); }
  };
  input.click();
}

async function restoreBackup(file, onReady) {
  const data = JSON.parse(await readFile(file, 'Text'));
  const project = validateProject(data);
  await onReady(project);
  toast('백업을 새 작업물로 복원했습니다.');
}

async function projectsPanel() {
  const list = await listProjects();
  return [
    ...heading('작업물', '이 기기(브라우저)에 저장된 작업물입니다. 자동 저장됩니다. 브라우저 데이터를 지우면 사라지니 JSON 백업을 남겨 주세요.'),
    h('div', { class: 'buttonRow' }, button('새 작업물', () => { ui.tab = 'templates'; emit('panel'); }), button('JSON 백업', () => runExport('json', state.project, state.pageIndex)), button('백업 복원', () => chooseFile('.json,application/json', restoreBackup))),
    h('div', { class: 'stack' }, list.map((p) => h('div', { class: `row ${p.id === state.project.id ? 'selected' : ''}` },
      h('button', { class: 'name', 'data-project': p.id, onclick: async () => switchTo(await getProject(p.id)) },
        p.name, h('small', { class: 'muted' }, ` ${p.type === 'web' ? '웹' : `${p.pages.length}쪽`} · ${new Date(p.updatedAt).toLocaleString('ko-KR')}`)),
      h('button', { class: 'icon danger', title: '삭제', 'aria-label': `${p.name} 삭제`, onclick: async () => {
        if (!confirm(`'${p.name}' 작업물을 삭제할까요? 삭제 전 사본은 보관함에 남습니다.`)) return;
        await flushSave(); await deleteProject(p.id);
        if (p.id === state.project.id) { const rest = await listProjects(); openProject(rest[0] || (await saveProject(projectFromTemplate('blankA4'))).project); }
        emit('panel');
      } }, '✕')))),
    h('div', { class: 'buttonRow' }, button('보관함(이전 사본)', async () => {
      const copies = await listCopies();
      const modal = openModal('보관함', h('div', { class: 'stack' }, copies.length ? copies.slice(0, 50).map((c) => h('div', { class: 'row' },
        h('span', { class: 'name' }, `${c.project.name} · ${c.reason} · ${new Date(c.savedAt).toLocaleString('ko-KR')}`),
        button('새 작업물로 복원', async () => { await switchTo(await restoreCopy(c.copyId)); modal.close(); }))) : h('p', { class: 'muted' }, '보관된 사본이 없습니다.')), { wide: true });
    })),
    h('h3', {}, '여러 기기 동기화'),
    ...cloudSection(),
  ];
}

function cloudSection() {
  if (!cloudState.configured) return [h('p', { class: 'hint' }, '클라우드가 설정되지 않아 이 기기에만 저장합니다. README의 Supabase 설정을 마치면 로그인할 수 있습니다.')];
  if (cloudState.user) return [
    h('p', { class: 'hint' }, `${cloudState.user.email} · ${cloudState.message}`),
    h('div', { class: 'buttonRow' }, button('지금 동기화', () => syncNow(true)), button('클라우드 목록', () => showCloudList(createAndOpen, switchTo)), button('로그아웃', signOut)),
  ];
  const email = h('input', { type: 'email', placeholder: '이메일', autocomplete: 'email', 'aria-label': '이메일' });
  const password = h('input', { type: 'password', placeholder: '비밀번호 (8자 이상)', autocomplete: 'current-password', 'aria-label': '비밀번호' });
  return [h('div', { class: 'stack' }, email, password, h('div', { class: 'buttonRow' }, button('로그인', () => signIn(email.value, password.value)), button('가입', () => signIn(email.value, password.value, true))))];
}

function templatesPanel() {
  return [
    ...heading('템플릿', '배경·장식·글자가 모두 따로 움직이는 요소입니다. “새 작업물”은 새로 만들고, “이 작업물에 쪽 추가”는 지금 작업물 뒤에 넣습니다.'),
    h('div', { class: 'stack' }, templates.map((t) => h('div', {}, big(t.label, t.hint, () => createAndOpen(projectFromTemplate(t.id)), { 'data-template': t.id, style: 'width:100%' }),
      state.project.type === 'canvas' ? button('이 작업물에 쪽 추가', () => { state.project.pages.splice(state.pageIndex + 1, 0, ...t.make()); state.pageIndex++; state.selection.clear(); commit(); }, { 'data-insert': t.id }) : null))),
  ];
}

const webSnippets = [
  ['제목', '<h2 style="margin:24px;font-size:32px">새 제목</h2>'], ['문단', '<p style="margin:16px 24px;line-height:1.7">새 문단을 입력하세요.</p>'],
  ['버튼', '<a href="#" style="display:inline-block;margin:16px 24px;padding:12px 24px;border-radius:999px;background:#5b3df5;color:#fff;text-decoration:none">버튼</a>'],
  ['구분선', '<hr style="margin:24px">'], ['색 상자', '<div style="margin:24px;padding:32px;border-radius:16px;background:#efecff">내용</div>'],
];

function elementsPanel() {
  if (state.project.type === 'web') return [...heading('요소', '선택한 요소 뒤에(선택이 없으면 페이지 끝에) 넣습니다.'), h('div', { class: 'stack' }, webSnippets.map(([label, html]) => button(label, () => webActions.insert(html))))];
  const add = (type, props) => () => addElement(createElement(type, props));
  return [
    ...heading('요소', '지금 페이지 가운데에 새 요소를 넣습니다.'),
    h('div', { class: 'stack' },
      big('제목 글자', '크고 굵게', add('text', { name: '제목', text: '제목을 입력하세요', fontSize: 64, fontWeight: 800, w: 620, h: 90, align: 'center' }), { id: 'addTitle' }),
      big('본문 글자', '두 번 눌러 수정', add('text', { name: '본문', fontSize: 28 }), { id: 'addText' }),
      button('사각형', add('rect', { name: '사각형' }), { id: 'addRect' }), button('원', add('ellipse', { name: '원', w: 180, h: 180 })),
      button('선', add('line', { name: '선', w: 360, h: 20, strokeWidth: 4 })), button('테두리 상자', add('rect', { name: '테두리 상자', fill: 'transparent', strokeWidth: 3, radius: 18, w: 360, h: 220 })),
      big('이미지 넣기', 'PNG · JPG · WEBP 그대로 배치', () => pickImage((data, canvas) => { const scale = Math.min(1, currentPage().w * 0.7 / canvas.width, currentPage().h * 0.7 / canvas.height); addElement(createElement('image', { name: '이미지', assetId: addAsset(state.project, data), w: Math.round(canvas.width * scale), h: Math.round(canvas.height * scale) })); }))),
  ];
}

function layersPanel() {
  if (state.project.type === 'web') {
    const doc = web.frame?.contentDocument;
    const nodes = doc?.body ? [...doc.body.querySelectorAll('*')].slice(0, 250) : [];
    return [...heading('레이어', '웹페이지의 구조입니다. 들여쓰기는 안에 들어 있다는 뜻입니다.'), ...nodes.map((n) => {
      let depth = 0; for (let p = n.parentElement; p && p !== doc.body; p = p.parentElement) depth++;
      return h('div', { class: `row ${web.selected.includes(n) ? 'selected' : ''}`, style: `padding-left:${6 + depth * 10}px` },
        h('button', { class: 'name', onclick: () => { selectWeb([n]); n.scrollIntoView({ block: 'center' }); } }, `${n.tagName.toLowerCase()} ${n.textContent.trim().slice(0, 18)}`),
        n.hasAttribute('data-miri-hidden') ? button('보이기', () => { n.removeAttribute('data-miri-hidden'); webActions.showAll(); }, { class: 'icon' }) : null,
        n.hasAttribute('data-miri-lock') ? h('span', {}, '🔒') : null);
    })];
  }
  const elements = currentPage().elements;
  return [
    ...heading('레이어', '위에 있을수록 앞에 보입니다. 잠긴 요소도 여기서 고를 수 있어요.'),
    ...[...elements].reverse().map((el) => h('div', { class: `row ${state.selection.has(el.id) ? 'selected' : ''}`, 'data-layer': el.id },
      h('button', { class: 'name', onclick: (e) => { selectElement(el, e.shiftKey || e.ctrlKey || e.metaKey); emit('selection'); } }, `${el.groupId ? '⛓ ' : ''}${el.name || el.text?.slice(0, 16) || el.type}`),
      h('button', { class: 'icon', title: el.hidden ? '보이기' : '숨기기', 'aria-label': el.hidden ? '보이기' : '숨기기', onclick: () => { el.hidden = !el.hidden; commit(); } }, el.hidden ? '🚫' : '👁'),
      h('button', { class: 'icon', title: el.locked ? '잠금 해제' : '잠그기', 'aria-label': el.locked ? '잠금 해제' : '잠그기', onclick: () => { el.locked = !el.locked; commit(); } }, el.locked ? '🔒' : '🔓'))),
  ];
}

export async function goToPage(index) {
  if (index < 0 || index >= state.project.pages.length) return;
  state.pageIndex = index; state.selection.clear(); web.selected = [];
  emit('all');
}
export async function pageOperation(kind) {
  const { pages } = state.project;
  const i = state.pageIndex;
  if (kind === 'add') { pages.splice(i + 1, 0, state.project.type === 'web' ? { id: uid('page'), name: '', sourceUrl: '', html: '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:sans-serif;margin:0;padding:24px}</style></head><body><h1>새 페이지</h1></body></html>' } : createPage(currentPage().w, currentPage().h)); state.pageIndex++; }
  if (kind === 'duplicate') { const copy = clone(currentPage()); copy.id = uid('page'); if (copy.elements) copy.elements = duplicateElements(copy.elements, 0); pages.splice(i + 1, 0, copy); state.pageIndex++; }
  if (kind === 'delete') {
    if (pages.length < 2) return toast('마지막 한 쪽은 지울 수 없습니다.');
    await checkpoint('쪽 삭제 전');
    pages.splice(i, 1); state.pageIndex = Math.min(i, pages.length - 1);
  }
  if (kind === 'up' && i > 0) { [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; state.pageIndex--; }
  if (kind === 'down' && i < pages.length - 1) { [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; state.pageIndex++; }
  state.selection.clear(); web.selected = [];
  commit();
}

function pagesPanel() {
  return [
    ...heading('페이지', '카드뉴스처럼 여러 장인 작업물을 관리합니다. 삭제하기 전에 보관함에 사본이 남습니다.'),
    h('div', { class: 'buttonRow' }, button('추가', () => pageOperation('add'), { id: 'addPage' }), button('복제', () => pageOperation('duplicate'), { id: 'duplicatePage' }), button('삭제', () => pageOperation('delete'), { id: 'deletePage', class: 'danger' }), button('위로', () => pageOperation('up'), { id: 'pageUp' }), button('아래로', () => pageOperation('down'), { id: 'pageDown' })),
    ...state.project.pages.map((p, i) => h('div', { class: `row ${i === state.pageIndex ? 'selected' : ''}` },
      h('button', { class: 'name', onclick: () => goToPage(i) }, `${i + 1}쪽 · ${p.elements ? p.elements.find((e) => e.type === 'text')?.text.split('\n')[0].slice(0, 16) || '빈 쪽' : '웹페이지'}`))),
  ];
}

function websitePanel() {
  const url = h('input', { type: 'url', placeholder: 'https://내-사이트.com', 'aria-label': '가져올 주소', id: 'importUrl', style: 'width:100%' });
  const code = h('input', { type: 'password', placeholder: '접근 코드(배포 서버에 설정한 경우)', 'aria-label': '접근 코드', autocomplete: 'off', style: 'width:100%' });
  const mine = h('input', { type: 'checkbox', id: 'rightsCheck' });
  const result = h('div', { id: 'importResult' });
  const run = async () => {
    result.textContent = '';
    if (!mine.checked) return result.append(h('p', { class: 'notice' }, '내가 소유했거나 수정·재사용 권한이 있는 사이트인지 먼저 확인해 주세요.'));
    result.append(h('p', { class: 'muted' }, '가져오는 중…'));
    try {
      const data = await fetchSite(url.value.trim(), code.value, cloudState.token);
      const project = htmlProject(data.html, data.title, data.finalUrl);
      await createAndOpen(project);
      toast(data.skipped?.length ? `가져왔습니다. 외부·대용량 파일 ${data.skipped.length}개는 제외했습니다.` : '가져왔습니다.');
    } catch (error) {
      result.textContent = '';
      result.append(h('div', { class: 'notice' }, h('b', {}, '가져오지 못했습니다'), h('br'), error.message, h('br'), '대신 아래의 HTML 파일 올리기, 코드 붙여넣기, 브라우저 스냅샷을 사용하세요.'));
    }
  };
  const isWeb = state.project.type === 'web';
  return [
    ...heading('웹·파일 가져오기', '원본 서버는 수정하지 않고 내 작업물로 복사합니다. 자바스크립트, 로그인, DB, 서버 동작은 복제되지 않습니다.'),
    h('h3', {}, '1. 공개 페이지 주소(HTTPS)'), url, code, h('label', { class: 'check' }, mine, '내 사이트이거나 사용 권한이 있습니다'), h('div', { class: 'buttonRow' }, button('주소로 가져오기', run, { class: 'primary', id: 'fetchButton' })), result,
    h('h3', {}, '2. 파일과 코드'),
    h('div', { class: 'stack' },
      big('HTML 파일 올리기', '배치 그대로 편집(원본 보존 모드)', () => chooseFile('.html,.htm,text/html', importHtmlFile), { id: 'importHtmlButton' }),
      big('HTML 코드 붙여넣기', '스크립트는 제거', () => pasteHtmlDialog(createAndOpen), { id: 'pasteButton' }),
      big('브라우저 스냅샷 코드 복사', '내 사이트의 개발자 도구 콘솔에서 실행', async () => toast(await copyText(snapshotCode) ? '복사했습니다. 내 사이트에서 F12 → Console에 붙여넣고 받은 파일을 올리세요. 화면의 개인정보는 먼저 지워 주세요.' : '복사하지 못했습니다.')),
      big('예시 웹페이지 열기', '기능을 시험해 볼 수 있어요', () => createAndOpen(htmlProject(sampleWebPage, '예시 웹페이지')), { id: 'sampleWeb' })),
    h('h3', {}, '3. 그림과 PDF'),
    h('div', { class: 'stack' },
      big('이미지에서 요소 만들기', 'PNG·JPG·WEBP, 글자 인식 후 검수', () => chooseFile('image/png,image/jpeg,image/webp', importImageFile), { id: 'importImageButton' }),
      big('PDF 가져오기', '글자 정보가 있으면 분리', () => chooseFile('application/pdf,.pdf', importPdfFile), { id: 'importPdfButton' })),
    isWeb ? h('h3', {}, '편집 방식 전환') : null,
    isWeb ? h('p', { class: 'hint' }, '지금은 원본 HTML/CSS 보존 모드입니다. 자유 배치가 필요하면 현재 화면 폭 기준으로 요소를 분리한 복사본을 만듭니다. 반응형은 사라지고 일부 장식은 빠질 수 있어요.') : null,
    isWeb ? button('요소 분리 모드 복사본 만들기', () => createAndOpen(webToCanvas(state.project, web.frame.contentDocument, state.project.name)), { id: 'splitModeButton' }) : null,
  ];
}

function deployPanel() {
  const project = state.project;
  const scan = privacyScan(project);
  const checks = ['개인정보·관리자 정보가 없는지 확인했습니다', '사진 속 얼굴은 모자이크했거나 공개 동의를 받았습니다', '외부 링크가 의도한 곳인지 확인했습니다', '글꼴·이미지·문구를 공개할 권한이 있습니다'].map((label) => ({ label, input: h('input', { type: 'checkbox' }) }));
  const zipButton = button('배포용 ZIP 만들기', () => runExport('zip', project, state.pageIndex).catch((e) => toast(e.message, 'error')), { class: 'primary', disabled: true, id: 'deployZip' });
  checks.forEach((c) => c.input.addEventListener('change', () => { zipButton.disabled = !checks.every((x) => x.input.checked); }));
  const url = h('input', { type: 'url', placeholder: 'https://배포된-주소', 'aria-label': '배포 주소', style: 'width:100%' });
  const record = async () => {
    const value = url.value.trim();
    if (!/^https:\/\/\S+\.\S+/.test(value)) return toast('https:// 로 시작하는 주소를 입력해 주세요.');
    let status = '확인 못 함';
    try {
      const response = await fetch('/api/check', { method: 'POST', headers: { 'content-type': 'application/json', 'x-miri-request': '1', ...(cloudState.token && { authorization: `Bearer ${cloudState.token}` }) }, body: JSON.stringify({ url: value }) });
      const data = await response.json();
      status = response.ok ? `응답 ${data.status}${data.title ? ` · ${data.title}` : ''}` : `확인 실패: ${data.error}`;
    } catch { status = '확인 서버에 연결할 수 없음'; }
    project.deployments ||= [];
    project.deployments.unshift({ url: value, status, at: Date.now() });
    const { scheduleSave } = await import('./state.js');
    scheduleSave(); emit('panel');
  };
  return [
    ...heading('배포', 'ZIP을 내려받아 새 Vercel 프로젝트나 새 GitHub 저장소에 올립니다. 이 앱은 기존 사이트를 건드리지 않습니다.'),
    h('h3', {}, '1. 공개 전 점검'),
    scan.findings.length ? h('div', { class: 'notice', id: 'scanResult' }, h('b', {}, '확인이 필요한 내용'), ...scan.findings.map((f) => h('div', {}, `${f.page}쪽 ${f.label}: ${f.samples.join(', ')}`))) : h('p', { class: 'muted', id: 'scanResult' }, '글자에서 자동 검사에 걸린 항목은 없습니다. 그림 속 내용은 검사하지 못합니다.'),
    h('p', { class: 'muted' }, `이미지 ${scan.images}개 · 외부 링크 ${scan.links.length}개`), ...scan.links.slice(0, 8).map((l) => h('div', { class: 'muted' }, l)),
    ...checks.map((c) => h('label', { class: 'check' }, c.input, c.label)),
    h('h3', {}, '2. 파일 만들기'), zipButton,
    h('h3', {}, '3. 올리기'),
    h('p', { class: 'hint' }, 'ZIP을 새 폴더에 풀고 “npx vercel”(새 프로젝트 선택) 또는 새 GitHub 저장소 + Pages를 사용합니다. 자세한 순서는 ZIP 안의 배포안내.txt에 있습니다. 로그인은 공식 CLI 화면에서 하세요.'),
    h('h3', {}, '4. 주소 확인과 기록'), url, h('div', { class: 'buttonRow' }, button('확인하고 기록', record)),
    ...(project.deployments || []).map((d) => h('div', { class: 'row' }, h('div', {}, h('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer' }, d.url), h('div', { class: 'muted' }, `${d.status} · ${new Date(d.at).toLocaleString('ko-KR')}`)))),
  ];
}

let renderToken = 0;
export async function renderPanel() {
  const rail = $('#rail');
  rail.textContent = '';
  rail.append(...tabs.map(([key, icon, label]) => h('button', { class: ui.tab === key ? 'active' : '', 'data-tab': key, onclick: () => { ui.tab = key; document.body.classList.add('showLeft'); document.body.classList.remove('showRight'); renderPanel(); } }, h('b', {}, icon), label)));
  const token = ++renderToken;
  const builders = { projects: projectsPanel, templates: templatesPanel, elements: elementsPanel, layers: layersPanel, pages: pagesPanel, website: websitePanel, deploy: deployPanel };
  const content = await builders[ui.tab]();
  if (token !== renderToken) return;
  const panel = $('#leftPanel');
  const scroll = panel.scrollTop;
  panel.textContent = '';
  panel.append(...content.filter(Boolean));
  panel.scrollTop = scroll;
}
