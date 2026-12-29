import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg=await b.new_page(viewport={'width':1366,'height':800}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: m.type=='error' and errs.append(m.text))
        await pg.goto('http://localhost:4173'); await pg.wait_for_selector('body[data-ready]')
        await pg.evaluate("""async()=>{const c=document.createElement('canvas');c.width=1000;c.height=1200;const x=c.getContext('2d');
x.fillStyle='#fdf0f4';x.fillRect(0,0,1000,1200);let r=7;const rnd=()=>(r=(r*16807)%2147483647)/2147483647;
for(let i=0;i<70;i++){const px=(i%7)*140+20,py=Math.floor(i/7)*115+20;x.fillStyle=`hsl(${rnd()*360},60%,70%)`;if(i%2)x.fillRect(px,py,50,34);else{x.beginPath();x.arc(px+20,py+20,18,0,7);x.fill();}}
x.fillStyle='#fff';x.fillRect(100,420,800,260);x.fillStyle='#a0204a';x.font='bold 80px sans-serif';x.fillText('프로그램 시간표',220,530);x.font='50px sans-serif';x.fillText('Learn and Grow',260,630);
const blob=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'busy.png',{type:'image/png'}));const f=document.querySelector('#fileInput');f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));}""")
        await pg.wait_for_selector('#home',state='hidden',timeout=300000); await pg.wait_for_timeout(1000)
        ev=lambda c: pg.evaluate("async()=>{const {state}=await import('/js/state.js');const l=state.project.pages[0].elements;"+c+"}")
        print(await ev("return l.map(e=>(e.pending?'hidden:':'')+(e.text||e.name))"))
        await pg.screenshot(path='/tmp/s/busy0.png')
        i=await ev("return l.find(e=>e.pending)?.id")
        r=await pg.locator(f'#surface [data-id="{i}"]').bounding_box(); await pg.mouse.dblclick(r['x']+r['width']/2,r['y']+r['height']/2)
        await pg.wait_for_selector('.textEditing',timeout=30000); await pg.keyboard.press('Control+a'); await pg.keyboard.type('바뀐 시간표'); await pg.mouse.click(1000,400); await pg.wait_for_timeout(800)
        print('edit', await ev("return l.some(e=>e.text==='바뀐 시간표'&&!e.pending)"))
        await pg.click('#liftButton'); s=await pg.locator('#surface').bounding_box()
        await pg.mouse.move(s['x']+2,s['y']+2); await pg.mouse.down(); await pg.mouse.move(s['x']+90,s['y']+70,steps=5); await pg.mouse.up(); await pg.wait_for_timeout(1500)
        print('lift', await ev("return l.some(e=>e.name==='떼어낸 그림')"))
        r=await pg.locator('#surface .el').last.bounding_box(); await pg.mouse.move(r['x']+10,r['y']+10); await pg.mouse.down(); await pg.mouse.move(r['x']+250,r['y']+200,steps=6); await pg.mouse.up(); await pg.wait_for_timeout(800)
        await pg.screenshot(path='/tmp/s/busy1.png'); print('errors',errs); await b.close()
asyncio.run(main())
