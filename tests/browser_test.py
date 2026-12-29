"""실제 Chrome 으로 화면을 조작하는 종합 테스트. 먼저 node server/index.js 를 켜 둡니다."""
import json, os, sys, zipfile, re, traceback, pathlib
from playwright.sync_api import sync_playwright

base = os.environ.get('MIRI_URL', 'http://127.0.0.1:4173/')
out = pathlib.Path(os.environ.get('MIRI_OUT', '/tmp/miri-test')); out.mkdir(parents=True, exist_ok=True)
chrome = os.environ.get('CHROME', '/usr/bin/google-chrome')
results = []

def check(name, condition, detail=''):
    results.append((name, bool(condition), str(detail)))
    print(('PASS ' if condition else 'FAIL ') + name + ('' if condition else f'  -> {detail}'))

def section(name, fn):
    try: fn()
    except Exception as error:
        traceback.print_exc(); check(name + ' (실행 오류)', False, str(error).split('\n')[0])

with sync_playwright() as p:
    args = {'args': ['--no-sandbox']}
    if os.path.exists(chrome): args['executable_path'] = chrome
    browser = p.chromium.launch(**args)
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    errors = []
    def watch(page):
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('dialog', lambda d: d.accept())
    page = context.new_page(); watch(page)
    ready = lambda pg: pg.wait_for_selector('body[data-ready=true]', timeout=20000)
    page.goto(base); ready(page)

    ev = lambda code, arg=None: page.evaluate("async (arg) => { const s = await import('/js/state.js'); const st = s.state; " + code + " }", arg)
    els = lambda: ev("return s.currentPage().elements")
    el = lambda name: next(e for e in els() if e['name'] == name)
    idle = lambda: (page.wait_for_function("() => ['이 기기에 저장됨','저장됨'].some(t => document.querySelector('#saveStatus').textContent.startsWith(t))", timeout=8000))
    def box(name): return page.locator(f'#surface [data-id="{el(name)["id"]}"]').bounding_box()
    def drag(x, y, dx, dy, alt=True):
        if alt: page.keyboard.down('Alt')
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + dx, y + dy, steps=6); page.mouse.up()
        if alt: page.keyboard.up('Alt')
    def layer(name, shift=False):
        page.click('[data-tab=layers]')
        page.locator(f'[data-layer="{el(name)["id"]}"] .name').click(modifiers=['Shift'] if shift else [])

    def editing():
        zoom = ev("return st.zoom")
        before = el('배지'); b = box('장식 점'); dot = el('장식 점')
        drag(b['x'] + b['width']/2, b['y'] + b['height']/2, 100, 50)
        moved = el('장식 점')
        check('드래그 이동', abs(moved['x'] - dot['x'] - 100/zoom) < 3 and abs(moved['y'] - dot['y'] - 50/zoom) < 3, (dot, moved))
        page.click('#undoButton'); check('되돌리기', el('장식 점')['x'] == dot['x'])
        page.click('#redoButton'); check('다시 실행', el('장식 점')['x'] == moved['x'])
        layer('안내 상자'); w = el('안내 상자')['w']
        h = page.locator('#overlay .handle-se').bounding_box()
        drag(h['x'] + h['width']/2, h['y'] + h['height']/2, -60, -30)
        check('핸들로 크기 변경', el('안내 상자')['w'] < w - 40, (w, el('안내 상자')['w']))
        layer('장식 점'); r = page.locator('#overlay .handle-rotate').bounding_box()
        drag(r['x'] + r['width']/2, r['y'] + r['height']/2, 30, 20)
        check('핸들로 회전', el('장식 점')['rot'] != 0, el('장식 점')['rot'])
        layer('일시'); layer('장소', True); layer('대상', True)
        check('다중 선택', ev("return st.selection.size") == 3)
        page.click('#rightPanel [data-align=right]')
        check('정렬', len({round(el(n)['x'] + el(n)['w']) for n in ['일시', '장소', '대상']}) == 1)
        page.click('#groupButton')
        check('그룹', el('일시')['groupId'] and el('일시')['groupId'] == el('대상')['groupId'])
        ev("st.selection.clear(); s.emit('selection')")
        b = box('장소'); x0 = el('일시')['x']; drag(b['x'] + 20, b['y'] + b['height']/2, 30, 0)
        check('그룹 함께 이동', el('일시')['x'] > x0 and ev("return st.selection.size") == 3)
        n = len(els()); page.keyboard.press('Control+d'); check('복제', len(els()) == n + 3)
        page.keyboard.press('Delete'); check('삭제', len(els()) == n)
        layer('제목'); page.click('#lockButton'); b = box('제목'); x0 = el('제목')['x']
        drag(b['x'] + 10, b['y'] + 10, 80, 0)
        check('잠금 요소는 안 움직임', el('제목')['x'] == x0)
        layer('제목'); page.click('#lockButton')
        page.click('[data-tab=layers]'); page.locator(f'[data-layer="{el("제목")["id"]}"] [aria-label="숨기기"]').click()
        check('숨김', el('제목')['hidden'] and not page.locator(f'#surface [data-id="{el("제목")["id"]}"]').is_visible())
        page.locator(f'[data-layer="{el("제목")["id"]}"] [aria-label="보이기"]').click()
        order = [e['name'] for e in els()]; layer('배지'); page.click('#rightPanel >> text=맨 앞')
        check('레이어 순서', els()[-1]['name'] == '배지')
        b = box('부제'); page.mouse.dblclick(b['x'] + 30, b['y'] + 15)
        page.keyboard.press('Control+a'); page.keyboard.insert_text('한글 편집 확인\n두 번째 줄')
        page.mouse.click(400, 880)
        check('화면에서 한글 직접 수정·줄바꿈', el('부제')['text'] == '한글 편집 확인\n두 번째 줄', repr(el('부제')['text']))
        layer('부제')
        field = page.locator('#rightPanel [data-key=letterSpacing]'); field.fill('3'); field.press('Tab')
        check('속성 패널(자간)', el('부제')['letterSpacing'] == 3)
        layer('부제'); f = page.locator('#rightPanel [data-key=letterSpacing]'); f.fill('2'); f.press('Tab')
        b = box('CONNECT LAB' if any(e['name'] == 'CONNECT LAB' for e in els()) else '주최'); page.mouse.click(b['x'] + b['width'] - 10, b['y'] + b['height']/2)
        check('입력 후 다른 요소 선택 시 패널 갱신', page.inner_text('#rightPanel h2') == '주최', page.inner_text('#rightPanel h2'))
        s_ = page.locator('#surface').bounding_box()
        ev("st.selection.clear(); s.emit('selection')")
        page.mouse.move(s_['x'] - 8, s_['y'] + s_['height'] * 0.66); page.mouse.down(); page.mouse.move(s_['x'] + s_['width'] + 8, s_['y'] + s_['height'] * 0.85, steps=8); page.mouse.up()
        check('끌어서 영역 선택', ev("return st.selection.size") >= 3, ev("return st.selection.size"))
        before = el('장소'); h_ = page.locator('#overlay .handle-scale').bounding_box()
        drag(h_['x'] + h_['width']/2, h_['y'] + h_['height']/2, -40, -20)
        check('여러 요소 크기 함께 변경', el('장소')['w'] < before['w'] and el('장소')['fontSize'] < before['fontSize'])
        page.click('#undoButton')
        z = ev("return st.zoom"); page.click('#zoomIn'); check('확대', ev("return st.zoom") > z); page.click('#zoomFit')

    def pages_and_storage():
        page.click('[data-tab=templates]'); page.click('[data-insert=cardNews]')
        check('템플릿 쪽 삽입', ev("return st.project.pages.length") == 4)
        page.click('[data-tab=pages]'); page.click('#addPage'); page.click('#duplicatePage')
        check('쪽 추가·복제', ev("return st.project.pages.length") == 6)
        i = ev("return st.pageIndex"); pid = ev("return s.currentPage().id"); page.click('#pageUp')
        check('쪽 순서 변경', ev("return st.pageIndex") == i - 1 and ev("return s.currentPage().id") == pid)
        page.click('#deletePage'); page.wait_for_timeout(200); page.click('#deletePage'); page.wait_for_timeout(200)
        check('쪽 삭제', ev("return st.project.pages.length") == 4)
        page.click('#prevPage'); before = ev("return st.pageIndex"); page.click('#nextPage')
        check('하단 페이지 이동', ev("return st.pageIndex") == before + 1)
        idle(); snapshot = ev("return JSON.stringify(st.project.pages)")
        page.reload(); ready(page)
        check('저장 후 새로고침 복원', ev("return JSON.stringify(st.project.pages)") == snapshot)
        other = context.new_page(); watch(other); other.goto(base); ready(other)
        ev("st.project.name = '첫 번째 탭 이름'; s.commit()"); idle(); original = ev("return st.project.id")
        other.evaluate("async () => { const s = await import('/js/state.js'); s.state.project.name = '두 번째 탭 이름'; s.commit(); await s.flushSave(); }")
        stored = ev("const d = await import('/js/storage.js'); return (await d.listProjects()).map(p => [p.id, p.name])")
        check('두 탭 충돌: 덮어쓰지 않고 사본', [original, '첫 번째 탭 이름'] in stored and any('충돌 사본' in n for _, n in stored), stored)
        other.close()

    def download(kind, name):
        page.click('#exportButton')
        with page.expect_download(timeout=90000) as info: page.click(f'[data-export={kind}]')
        d = info.value; path = out / name; d.save_as(path)
        check(f'{kind} 다운로드 ({d.suggested_filename}, {path.stat().st_size:,} bytes)', path.stat().st_size > 500)
        page.wait_for_selector('#downloadStatus'); page.click('.closeButton')
        return path

    def exports():
        ev("const t = await import('/js/templates.js'); const panels = await import('/js/panels.js'); await panels.createAndOpen(t.projectFromTemplate('findId'))")
        ev("s.currentPage().elements.push({...s.currentPage().elements[0], id:'hiddenOne', type:'text', text:'숨긴비밀문구', hidden:true, fontFamily:'Pretendard', fontSize:20, fontWeight:400}); s.commit()")
        png = download('png', 'poster.png')
        data = png.read_bytes(); width = int.from_bytes(data[16:20], 'big'); height = int.from_bytes(data[20:24], 'big')
        check('PNG 3배 해상도', (width, height) == (2382, 3369), (width, height))
        pdf = download('pdf', 'poster.pdf'); check('PDF 형식', pdf.read_bytes()[:5] == b'%PDF-')
        edit = download('editHtml', 'edit.html'); visitor = download('visitorHtml', 'visitor.html')
        check('방문자 HTML에 숨긴 내용 없음', '숨긴비밀문구' not in visitor.read_text() and 'miriProject' not in visitor.read_text())
        check('편집 HTML에는 편집 정보 있음', 'id="miriProject"' in edit.read_text())
        ev("st.project.assets.unused1 = 'data:image/png;base64,UNUSEDORIGINAL'")
        backup = download('json', 'backup.json')
        check('안 쓰는 그림 원본은 백업에서 제외', 'UNUSEDORIGINAL' not in backup.read_text())
        viewer = context.new_page(); watch(viewer); viewer.goto(visitor.as_uri()); viewer.wait_for_timeout(500)
        check('내보낸 방문자 HTML 브라우저에서 열기', viewer.get_by_text('CONNECT LAB').is_visible())
        viewer.set_viewport_size({'width': 390, 'height': 800}); viewer.wait_for_timeout(300)
        check('방문자 HTML 좁은 화면에 맞춤', viewer.evaluate("document.documentElement.scrollWidth <= 392"))
        viewer.screenshot(path=str(out / 'visitor-mobile.png')); viewer.close()
        count = ev("const d = await import('/js/storage.js'); return (await d.listProjects()).length")
        page.click('[data-tab=projects]')
        with page.expect_file_chooser() as chooser: page.click('text=백업 복원')
        chooser.value.set_files(str(backup)); page.wait_for_timeout(800)
        check('JSON 복원은 새 작업물', ev("const d = await import('/js/storage.js'); return (await d.listProjects()).length") == count + 1)
        with page.expect_file_chooser() as chooser:
            page.click('[data-tab=website]'); page.click('#importHtmlButton')
        chooser.value.set_files(str(edit)); page.wait_for_timeout(800)
        check('편집 HTML 다시 가져오면 요소 유지', ev("return st.project.type") == 'canvas' and len(els()) >= 14)
        ev("const t = await import('/js/templates.js'); const panels = await import('/js/panels.js'); await panels.createAndOpen(t.projectFromTemplate('cardNews'))")
        archive = download('zip', 'cards.zip')
        with zipfile.ZipFile(archive) as z:
            names = z.namelist(); z.extractall(out / 'zip')
        check('ZIP 구성', {'index.html', 'pages/page-1.html', 'pages/page-3.html', '배포안내.txt', 'assets/viewer.js'} <= set(names), names)
        site = context.new_page(); watch(site); site.goto((out / 'zip/index.html').as_uri()); site.click('text=2쪽 보기')
        site.wait_for_timeout(600); site.screenshot(path=str(out / 'zip-page2.png'))
        check('ZIP 압축 해제 후 페이지 이동', site.get_by_text('작은 질문').is_visible())
        check('ZIP 글꼴 로드', site.evaluate("async () => { await document.fonts.ready; return [...document.fonts].some(f => f.family.includes('Black Han') && f.status === 'loaded') }"))
        site.close()
        ev("s.state.pageIndex = 0"); download('png', 'card.png')

    evil = """<!doctype html><html><head><title>내 사이트</title><meta http-equiv="refresh" content="0;url=https://evil.example"><meta name="csrf-token" content="TOKEN123">
<style>@import url(https://evil.example/a.css);body{font-family:sans-serif;margin:0}.wrap{max-width:900px;margin:auto;padding:20px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}.c{background:#eef;padding:20px;border-radius:12px;min-height:400px;background-image:u\\72l(https://evil.example/t.png)}</style></head>
<body onload="parent.pwned=1"><script>parent.pwned=2</script><div class="wrap"><h1 id="t">제목입니다</h1><p>본문 문장입니다.</p><div class="grid"><div class="c">가</div><div class="c">나</div><div class="c">다</div></div>
<a href="javascript:alert(1)">나쁜 링크</a><form action="https://evil.example"><input type="hidden" name="token" value="SECRETVALUE"><input value="개인입력"><textarea>메모비밀</textarea></form><img src="https://evil.example/x.png" onerror="parent.pwned=3"><iframe src="https://evil.example"></iframe></div></body></html>"""

    def web_editing():
        requests = []
        page.on('request', lambda r: requests.append(r.url) if 'evil.example' in r.url else None)
        page.click('[data-tab=website]'); page.click('#pasteButton'); page.fill('#pasteArea', evil); page.click('#applyPaste')
        page.wait_for_timeout(1200)
        stored = ev("return s.currentPage().html")
        bad = [w for w in ['<script', 'onload', 'onerror', 'javascript:', 'TOKEN123', 'SECRETVALUE', '개인입력', '메모비밀', '<iframe', 'evil.example/a.css', 'evil.example/t.png', 'http-equiv="refresh"'] if w in stored]
        check('HTML 정제', not bad, bad)
        check('스크립트 미실행·외부 요청 없음', page.evaluate("window.pwned") is None and not requests, requests)
        frame = page.frame_locator('#webFrame')
        frame.locator('#t').click()
        check('웹 요소 선택(샌드박스 안)', page.locator('#rightPanel').get_by_text('<h1>').is_visible())
        size = page.locator('#rightPanel [data-css=font-size]'); size.fill('60px'); size.press('Tab'); page.wait_for_timeout(300)
        check('웹 요소 스타일 변경', '60px' in ev("return s.currentPage().html"))
        frame.locator('#t').dblclick(); page.keyboard.press('Control+a'); page.keyboard.insert_text('바꾼 제목'); frame.locator('p').click(); page.wait_for_timeout(300)
        check('웹 글자 직접 수정(contenteditable)', '바꾼 제목' in ev("return s.currentPage().html"))
        page.click('#duplicateButton'); page.wait_for_timeout(300)
        check('웹 요소 복제', ev("return s.currentPage().html").count('본문 문장입니다') == 2)
        page.click('#undoButton'); page.wait_for_timeout(500)
        check('웹 되돌리기', ev("return s.currentPage().html").count('본문 문장입니다') == 1)
        frame.locator('.c').first.click(); n_ = ev("return s.currentPage().html").count('class="c"'); page.keyboard.press('Delete'); page.wait_for_timeout(300)
        removed = ev("return s.currentPage().html").count('class="c"'); frame.locator('h1').click(); page.keyboard.press('Control+z'); page.wait_for_timeout(500)
        check('웹 화면 안 단축키(Delete, Ctrl+Z)', removed == n_ - 1 and ev("return s.currentPage().html").count('class="c"') == n_, (n_, removed))
        columns = lambda: frame.locator('.grid').evaluate("n => getComputedStyle(n).gridTemplateColumns.split(' ').length")
        wide = columns(); page.click('#widthBox [data-width="390"]'); page.wait_for_timeout(600)
        check('반응형 유지(휴대폰 1열)', wide >= 3 and columns() == 1, (wide, columns()))
        frame.locator('body').evaluate("b => b.ownerDocument.defaultView.scrollTo(0, 500)")
        check('편집 중 스크롤 가능', frame.locator('body').evaluate("b => b.ownerDocument.defaultView.scrollY") > 300)
        page.click('#widthBox [data-width="1280"]'); page.wait_for_timeout(500)
        page.screenshot(path=str(out / 'web-mode.png'))
        html = download('visitorHtml', 'web-visitor.html').read_text(); check('웹 방문자 HTML', '바꾼 제목' in html and 'data-miri' not in html)
        download('png', 'web.png'); download('zip', 'web.zip')
        page.click('[data-tab=website]'); page.click('#splitModeButton'); page.wait_for_timeout(1000)
        check('요소 분리 모드 복사본', ev("return st.project.type") == 'canvas' and any(e['type'] == 'text' and e['text'] == '바꾼 제목' for e in els()))
        page.screenshot(path=str(out / 'split-mode.png'))

    def image_import():
        maker = context.new_page()
        maker.set_content('<body style="margin:0;width:900px;height:1100px;background:#f7f3ea;font-family:sans-serif;color:#202040"><h1 style="position:absolute;left:80px;top:80px;margin:0;font-size:72px">겨울 독서 모임</h1><p style="position:absolute;left:80px;top:240px;margin:0;font-size:36px">매주 토요일 오후 두 시</p><div style="position:absolute;left:300px;top:500px;width:300px;height:300px;border-radius:50%;background:#e0567a"></div></body>')
        maker.set_viewport_size({'width': 900, 'height': 1100}); maker.screenshot(path=str(out / 'input.png'))
        maker.screenshot(path=str(out / 'input.jpg'), type='jpeg')
        maker.close()
        page.click('[data-tab=website]')
        with page.expect_file_chooser() as chooser: page.click('#importImageButton')
        chooser.value.set_files(str(out / 'input.png'))
        page.wait_for_selector('#applyCandidates', timeout=90000)
        texts = page.locator('.candidate textarea').evaluate_all("n => n.map(x => x.value)")
        joined = ''.join(texts).replace(' ', '')
        check('OCR 한국어 후보', '겨울' in joined and '토요일' in joined, texts)
        rows = page.locator('.candidate').count(); check('도형 후보', page.locator('.candidate:has-text("이미지 조각")').count() >= 1)
        page.screenshot(path=str(out / 'ocr-review.png'))
        first = page.locator('.candidate input[type=checkbox]').first
        first.check(); page.click('text=상하 나누기'); check('후보 분할', page.locator('.candidate').count() == rows + 1)
        page.locator('.candidate input[type=checkbox]').nth(0).check(); page.locator('.candidate input[type=checkbox]').nth(1).check(); page.click('.review >> text=합치기')
        check('후보 합치기', page.locator('.candidate').count() == rows)
        box_ = page.locator('.reviewCanvas').bounding_box()
        page.mouse.move(box_['x'] + 10, box_['y'] + box_['height'] - 60); page.mouse.down(); page.mouse.move(box_['x'] + 90, box_['y'] + box_['height'] - 10); page.mouse.up()
        check('후보 직접 그리기', page.locator('.candidate').count() == rows + 1)
        page.locator('.candidate input[type=checkbox]').last.check(); page.click('.review .buttonRow >> text=삭제')
        check('후보 삭제', page.locator('.candidate').count() == rows)
        page.click('#applyCandidates'); page.wait_for_timeout(800)
        names = [e['name'] for e in els()]
        check('이미지 → 요소 생성, 원본 보존', '원본 보존' in names and any(e['type'] == 'text' for e in els()), names)
        page.screenshot(path=str(out / 'image-imported.png'))
        piece = next(e for e in els() if e['name'].startswith('이미지 조각'))
        layer(piece['name']); old = piece['assetId']; page.click('#maskButton'); page.wait_for_selector('.paintCanvas')
        page.click('[data-mode=mosaic]'); b = page.locator('.paintCanvas').bounding_box()
        page.mouse.move(b['x'] + b['width']/2, b['y'] + 10); page.mouse.down(); page.mouse.move(b['x'] + b['width']/2 + 20, b['y'] + 30); page.mouse.up()
        page.click('[data-mode=split]'); page.mouse.move(b['x'] + 20, b['y'] + 20); page.mouse.down(); page.mouse.move(b['x'] + b['width']/2, b['y'] + b['height']/2); page.mouse.up()
        count = len(els()); page.click('.modal >> text=적용'); page.wait_for_timeout(500)
        check('마스크 수정·모자이크·분리', len(els()) == count + 1 and next(e for e in els() if e['name'] == piece['name'])['assetId'] != old)
        with page.expect_file_chooser() as chooser:
            page.click('[data-tab=website]'); page.click('#importImageButton')
        chooser.value.set_files(str(out / 'input.jpg')); page.wait_for_selector('#applyCandidates', timeout=90000)
        check('JPG 입력', page.locator('.candidate').count() >= 2); page.click('text=분리 없이 원본만 넣기'); page.wait_for_timeout(500)

    def pdf_import():
        maker = context.new_page()
        maker.set_content('<style>@page{size:A4;margin:0}body{margin:0;font-family:sans-serif}</style><div style="height:120px;background:#3b2fb0"></div><h1 style="margin:40px 60px;color:#c02050">상담 교안 첫 장</h1><p style="margin:0 60px;font-size:20px">듣기와 공감의 기본을 배웁니다.</p><div style="page-break-before:always;padding:60px"><h2>두 번째 쪽</h2></div>')
        maker.pdf(path=str(out / 'text.pdf'), format='A4', print_background=True)
        maker.set_content(f'<style>@page{{margin:0}}body{{margin:0}}</style><img src="data:image/png;base64,{__import__("base64").b64encode((out / "input.png").read_bytes()).decode()}" style="width:600px">')
        maker.pdf(path=str(out / 'scan.pdf'), format='A4'); maker.close()
        page.click('[data-tab=website]')
        with page.expect_file_chooser() as chooser: page.click('#importPdfButton')
        chooser.value.set_files(str(out / 'text.pdf')); page.wait_for_selector('#applyPdf', timeout=30000)
        check('PDF 분석표', page.locator('.report tr').count() == 3)
        page.click('#applyPdf'); page.wait_for_timeout(3000)
        texts = [e['text'] for e in els() if e['type'] == 'text']
        check('PDF 한글 텍스트 분리', any('상담' in t for t in texts) and any('공감' in t for t in texts), texts)
        check('PDF 쪽 단위', ev("return st.project.pages.length") == 2)
        page.screenshot(path=str(out / 'pdf-imported.png'))
        leftover = ev("""const pg = s.currentPage(); const bg = pg.elements.find(e => e.name.startsWith('PDF 배경')); const t = pg.elements.find(e => e.type === 'text');
          const img = new Image(); img.src = st.project.assets[bg.assetId]; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
          const d = x.getImageData(t.x * 2, t.y * 2, t.w * 2, t.h * 2).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] < 600) n++; return n;""")
        check('PDF 배경에서 글자 제거(이중 표시 없음)', leftover < 20, leftover)
        with page.expect_file_chooser() as chooser:
            page.click('[data-tab=website]'); page.click('#importPdfButton')
        chooser.value.set_files(str(out / 'scan.pdf')); page.wait_for_selector('#applyPdf', timeout=30000)
        check('스캔 PDF 한계 안내', page.get_by_text('스캔 PDF로 보입니다').is_visible())
        page.click('#applyPdf'); page.wait_for_timeout(2000)
        check('스캔 PDF는 그림으로만', not any(e['type'] == 'text' for e in els()) and len(els()) == 2)

    def url_cases():
        page.click('[data-tab=website]')
        def attempt(url, rights=True):
            page.fill('#importUrl', url); page.set_checked('#rightsCheck', rights); page.click('#fetchButton')
            page.wait_for_selector('#importResult .notice', timeout=30000); return page.inner_text('#importResult')
        check('권한 미확인 차단', '권한' in attempt('https://example.com', False))
        check('HTTP 거부', 'https' in attempt('http://example.com'))
        check('사설 주소 거부', '내부 네트워크' in attempt('https://192.168.0.1/'))
        check('메타데이터 주소 거부', '내부 네트워크' in attempt('https://169.254.169.254/latest/meta-data'))
        check('대체 경로 안내', '붙여넣기' in page.inner_text('#importResult'))
        page.route('**/api/import', lambda r: r.fulfill(json={'html': '<title>x</title><h1>가져온 제목</h1>', 'title': '가져온 사이트', 'finalUrl': 'https://my.example.com/', 'skipped': []}))
        page.fill('#importUrl', 'https://my.example.com'); page.set_checked('#rightsCheck', True); page.click('#fetchButton'); page.wait_for_timeout(1500)
        check('주소 가져오기 성공 화면(서버 응답 대역)', ev("return st.project.name") == '가져온 사이트' and '가져온 제목' in ev("return s.currentPage().html"))
        page.unroute('**/api/import')

    def deploy_panel():
        ev("const t = await import('/js/templates.js'); const panels = await import('/js/panels.js'); const pr = t.projectFromTemplate('findId'); pr.pages[0].elements.find(e => e.name === '장소').text = '문의 010-1234-5678 / test@example.com'; await panels.createAndOpen(pr)")
        page.click('[data-tab=deploy]'); text = page.inner_text('#scanResult')
        check('개인정보 점검', '전화번호' in text and '이메일' in text and '010-1234-5678' not in text, text)
        check('점검 전에는 ZIP 잠김', page.is_disabled('#deployZip'))
        for box_ in page.locator('#leftPanel input[type=checkbox]').all(): box_.check()
        check('확인 후 ZIP 가능', page.is_enabled('#deployZip'))

    def cloud_logic():
        result = page.evaluate("""async () => {
          const cloud = await import('/js/cloud.js'); const rows = new Map(); const files = new Map();
          const client = { storage: { from: () => ({ upload: async (path, blob) => files.has(path) ? { error: { message: 'exists' } } : (files.set(path, blob), { error: null }), download: async (path) => ({ data: files.get(path), error: null }) }) },
            from: () => ({ select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => ({ data: rows.get(id) || null, error: null }) }), order: async () => ({ data: [...rows.values()], error: null }) }),
              insert: async (r) => (rows.set(r.id, r), { error: null }),
              update: (r) => ({ eq: (_c, id) => ({ eq: (_d, rev) => ({ select: async () => { const row = rows.get(id); if (row.revision !== rev) return { data: [], error: null }; rows.set(id, { ...row, ...r }); return { data: [{ id }], error: null }; } }) }) }) }) };
          const a = await cloud.pushProject(client, 'user1', { id: 'p1', name: 'A', cloudRevision: 0 });
          const b = await cloud.pushProject(client, 'user1', { id: 'p1', name: 'B', cloudRevision: a.revision });
          const stale = await cloud.pushProject(client, 'user1', { id: 'p1', name: '옛 기기', cloudRevision: a.revision });
          const pulled = await cloud.pullProject(client, rows.get('p1'));
          return { a, b, stale, pulled: pulled.name, files: files.size, prefix: [...files.keys()].every(k => k.startsWith('user1/p1/')) };
        }""")
        check('동기화 로직(가짜 서버): 판 관리·충돌 거부', result['b'] == {'status': 'synced', 'revision': 2} and result['stale']['status'] == 'conflict' and result['pulled'] == 'B' and result['files'] == 2 and result['prefix'], result)

    def mobile():
        m = browser.new_context(viewport={'width': 390, 'height': 800}, has_touch=True, is_mobile=True)
        pg = m.new_page(); watch(pg); pg.goto(base); ready(pg)
        pg.screenshot(path=str(out / 'mobile.png'))
        check('모바일 가로 넘침 없음', pg.evaluate("document.documentElement.scrollWidth <= 391"))
        pg.tap('#surface [data-id] >> text=CONNECT LAB'); pg.tap('#toggleRight')
        check('모바일 선택·속성 열기', pg.locator('#rightPanel').is_visible() and pg.locator('#duplicateButton').is_visible())
        pg.screenshot(path=str(out / 'mobile-props.png'))
        pg.tap('#toggleLeft'); check('모바일 도구 열기', pg.locator('#leftPanel').is_visible()); m.close()

    for name, fn in [('편집', editing), ('페이지·저장', pages_and_storage), ('내보내기', exports), ('웹 편집', web_editing), ('이미지 가져오기', image_import), ('PDF 가져오기', pdf_import), ('주소 가져오기', url_cases), ('배포', deploy_panel), ('클라우드', cloud_logic), ('모바일', mobile)]:
        print('==', name)
        section(name, fn)
        page.keyboard.press('Escape')
        page.evaluate("document.querySelectorAll('.overlay').forEach(n => n.remove())")
    unexpected = [e for e in errors if not re.search(r'Failed to load resource|Blocked script execution|status of 4', e)]
    check('콘솔 오류 없음', not unexpected, unexpected[:8])
    browser.close()

passed = sum(1 for _, ok, _ in results if ok)
print(f'\n{passed}/{len(results)} 통과')
json.dump(results, open(out / 'results.json', 'w'), ensure_ascii=False, indent=1)
sys.exit(0 if passed == len(results) else 1)
