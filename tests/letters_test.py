import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg=await b.new_page(viewport={'width':1366,'height':800}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: m.type=='error' and errs.append(m.text))
        await pg.goto('http://localhost:4173'); await pg.wait_for_selector('body[data-ready]')
        await pg.evaluate("""async()=>{const c=document.createElement('canvas');c.width=1080;c.height=1350;const x=c.getContext('2d');
x.fillStyle='#f6efe2';x.fillRect(0,0,1080,1350);x.textBaseline='alphabetic';
const spread=(t,y,font,col,gap)=>{x.font=font;x.fillStyle=col;let px=90;for(const ch of t){x.fillText(ch,px,y);px+=x.measureText(ch).width+gap;}};
spread('UNBOX',300,'900 150px Impact, sans-serif','#c0392b',45);
spread('CHRISTMAS',520,'bold 100px Georgia','#1e5631',24);
const cols=['#e67e22','#8e44ad','#2980b9','#16a085','#c0392b'];x.font='bold 170px "Comic Sans MS", cursive';[...'PARTY'].forEach((ch,i)=>{x.save();x.translate(140+i*180,800+(i%2)*50);x.rotate((i%2?1:-1)*0.18);x.fillStyle=cols[i];x.fillText(ch,0,0);x.restore();});
x.lineWidth=5;x.strokeStyle='#222';x.font='900 170px sans-serif';x.strokeText('WINTER',150,1100);
const blob=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'letters.png',{type:'image/png'}));const f=document.querySelector('#fileInput');f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));}""")
        await pg.wait_for_selector('#home',state='hidden',timeout=300000); await pg.wait_for_timeout(1000)
        ev=lambda c: pg.evaluate("async()=>{const {state}=await import('/js/state.js');const l=state.project.pages[0].elements;"+c+"}")
        print(await ev("return l.map(e=>e.type+':'+(e.text||e.name))"))
        await pg.screenshot(path='/tmp/s/letters.png')
        i=await ev("const e=l.find(e=>e.type==='image'&&!e.locked);return e?.id")
        if i:
            r=await pg.locator(f'#surface [data-id="{i}"]').bounding_box(); await pg.mouse.dblclick(r['x']+r['width']/2,r['y']+r['height']/2)
            await pg.wait_for_selector('.textEditing',timeout=90000); await pg.keyboard.type('NEW'); await pg.mouse.click(400,400); await pg.wait_for_timeout(500)
            print('dblclick->edit', await ev("return l.some(e=>e.text==='NEW')"))
        print('errors',errs); await b.close()
asyncio.run(main())
