import asyncio, os, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        pg=await b.new_page(viewport={'width':1366,'height':800}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: m.type=='error' and errs.append(m.text))
        await pg.goto('http://localhost:4173'); await pg.wait_for_selector('body[data-ready]')
        await pg.set_input_files('#fileInput','/tmp/s/poster.png'); await pg.wait_for_selector('#home',state='hidden',timeout=240000); await pg.wait_for_timeout(800)
        ev=lambda c: pg.evaluate("async()=>{const {state}=await import('/js/state.js');const l=state.project.pages[state.pageIndex].elements;"+c+"}")
        async def box(name): 
            i=await ev(f"return l.find(e=>e.name==={name!r}||e.text==={name!r}).id"); return await pg.locator(f'#surface [data-id="{i}"]').bounding_box()
        def check(n,c): print('PASS' if c else 'FAIL',n)
        r=await box('Find'); await pg.mouse.dblclick(r['x']+r['width']/3,r['y']+r['height']/2); await pg.keyboard.press('Control+a'); await pg.keyboard.type('찾기'); await pg.mouse.click(90,700 if False else 400); await pg.wait_for_timeout(300)
        check('글자 직접 수정', await ev("return l.some(e=>e.text==='찾기')"))
        r=await box('사진'); x0=await ev("return l.find(e=>e.name==='사진').x")
        await pg.mouse.move(r['x']+20,r['y']+10); await pg.mouse.down(); await pg.mouse.move(r['x']+80,r['y']+60,steps=5); await pg.mouse.up()
        check('그림 끌어 옮기기', await ev("return l.find(e=>e.name==='사진').x")!=x0)
        await pg.click('#undoButton'); check('되돌리기', await ev("return l.find(e=>e.name==='사진').x")==x0)
        n=await ev("return l.length")
        r=await box('사진'); await pg.mouse.click(r['x']+20,r['y']+10); await pg.keyboard.press('Delete'); check('삭제', await ev("return l.length")==n-1); await pg.click('#undoButton')
        r=await box('그림 조각'); 
        await ev("const s=await import('/js/state.js');const p=l.filter(e=>e.name==='그림 조각');state.selection=new Set([p[0].id,p[1].id]);s.emit('selection')")
        await pg.click('#mergeButton'); await pg.wait_for_timeout(1500); check('하나로 합치기', await ev("return l.some(e=>e.name==='합친 그림') && l.length")==n-1)
        await ev("const s=await import('/js/state.js');state.selection=new Set([l.find(e=>e.name==='합친 그림').id]);s.emit('selection')")
        await pg.screenshot(path='/tmp/s/sel.png')
        await pg.click('#maskButton'); await pg.wait_for_selector('.paintCanvas'); check('지우개 창',True); await pg.click('.closeButton')
        await pg.click('#toTextButton'); await pg.wait_for_function("()=>!document.querySelector('#toTextButton')",timeout=90000); check('그림→글자 상자',True)
        await pg.click('#addText'); await pg.click('#addRect'); await pg.click('#addPage'); check('새 쪽', await pg.locator('.thumb').count()==2)
        await pg.wait_for_timeout(900); await pg.click('#homeButton'); await pg.wait_for_selector('.recent .open'); await pg.click('.recent .open'); await pg.wait_for_timeout(500); check('이어서 작업', await pg.locator('.thumb').count()==2)
        await pg.click('#downloadButton')
        async with pg.expect_download() as d: await pg.click('[data-export=png]')
        check('PNG 저장', os.path.getsize(await (await d.value).path())>10000)
        print('errors',errs); await b.close()
asyncio.run(main())
