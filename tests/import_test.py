import asyncio, os, json, sys
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright
O='/tmp/s'
F='/usr/share/fonts'
def font(sz):
    import glob
    c=['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc']
    return ImageFont.truetype(c[0],sz)
im=Image.new('RGB',(1080,1350),(29,23,64)); d=ImageDraw.Draw(im)
d.ellipse((760,-120,1220,340),fill=(96,68,232)); d.ellipse((-180,1100,260,1540),fill=(214,92,130))
d.rounded_rectangle((90,150,430,230),40,fill=(255,209,102)); d.text((130,165),'자기이해 워크숍',font=font(34),fill=(30,25,60))
d.text((90,290),'Find',font=font(170),fill='white'); d.text((90,480),'your ID',font=font(170),fill='white')
d.text((90,730),'나를 설명하는 한 문장',font=font(56),fill=(220,215,250))
d.rounded_rectangle((90,880,990,1150),30,fill=(255,255,255)); d.text((140,930),'일시 3월 14일 오후 2시',font=font(40),fill=(30,25,60)); d.text((140,1030),'장소 광주 청년센터',font=font(40),fill=(30,25,60))
d.polygon([(900,700),(940,780),(1020,790),(960,840),(980,920),(900,875),(820,920),(840,840),(780,790),(860,780)],fill=(255,180,60))
# 사진 비슷한 영역
import random
ph=Image.effect_noise((260,200),80).convert('RGB'); 
im.paste(ph,(700,400))
im.save(O+'/poster.png')
open(O+'/page.html','w').write('''<html><head><title>시험 페이지</title><style>body{margin:0;font-family:sans-serif;background:#faf7ff}header{background:linear-gradient(135deg,#5b3df5,#ff6f91);color:#fff;padding:60px;text-align:center}h1{font-size:56px;margin:0}.c{display:flex;gap:24px;padding:40px}.card{flex:1;background:#fff;border-radius:16px;padding:24px;box-shadow:0 4px 20px #0001}</style></head><body><header><h1>청년 <b>성장</b> 프로그램</h1><p>함께 배우는 8주</p></header><div class="c"><div class="card"><h2>북클럽</h2><p>월 1회 모임</p></div><div class="card"><svg width="80" height="80"><circle cx="40" cy="40" r="36" fill="#ffb03a"/></svg><p>워크숍</p></div></div></body></html>''')
async def main(base):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'))
        pg=await b.new_page(viewport={'width':1366,'height':800}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: m.type=='error' and errs.append(m.text))
        await pg.goto(base); await pg.wait_for_selector('body[data-ready]'); await pg.screenshot(path=O+'/home.png')
        async def imp(path,name):
            await pg.set_input_files('#fileInput',path)
            await pg.wait_for_selector('#home',state='hidden',timeout=240000); await pg.wait_for_timeout(1000)
            info=await pg.evaluate("async()=>{const {state}=await import('/js/state.js');return state.project.pages.map(p=>p.elements.map(e=>[e.type,e.name,e.text||'',e.x,e.y,e.w,e.h]))}")
            print(name,len(info),'쪽'); [print('  ',e) for e in info[0]]
            await pg.screenshot(path=f'{O}/{name}.png')
        await imp(O+'/poster.png','img')
        # 모두 옮겨 배경 복원 확인
        await pg.evaluate("async()=>{const {state,commit}=await import('/js/state.js');state.project.pages[0].elements.forEach((e,i)=>{if(!e.locked){e.x+=(i%2?70:-70);e.y+=40}});commit()}")
        await pg.wait_for_timeout(500); await pg.screenshot(path=O+'/moved.png'); await pg.click('#undoButton')
        await pg.click('#downloadButton')
        async with pg.expect_download() as dl: await pg.click('[data-export=pdf]')
        await (await dl.value).save_as(O+'/out.pdf'); await pg.click('.closeButton')
        await pg.click('#homeButton'); await imp(O+'/out.pdf','pdf')
        await pg.click('#homeButton'); await imp(O+'/page.html','html')
        await pg.click('#homeButton'); await pg.fill('#urlInput','example.org'); 
        await pg.route('**/api/import',lambda r: r.fulfill(json={'html':open(O+'/page.html').read(),'title':'주소시험','skipped':[]}))
        await pg.click('#urlForm button'); await pg.wait_for_selector('#home',state='hidden',timeout=60000); print('url ok')
        await pg.set_viewport_size({'width':390,'height':780}); await pg.wait_for_timeout(300); await pg.screenshot(path=O+'/mobile.png')
        print('errors',errs); await b.close()
asyncio.run(main(sys.argv[1]))
