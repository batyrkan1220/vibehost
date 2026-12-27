"""Сабақ видеосын кадрлап шығарады. Репозиторий түбірінде: python3 -m http.server 8099 --bind 127.0.0.1
   python3 tools/lesson/render.py <шығыс папка> <жұмысшы 0|1> [kz]"""
import sys,os,asyncio,subprocess,time
from playwright.async_api import async_playwright
OUT,W=sys.argv[1],int(sys.argv[2]); FPS=30; Q='?lang=kz' if sys.argv[3:]==['kz'] else ''; N=int((381.6 if Q else 392.4)*FPS); C=600
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); g=await b.new_page(viewport=dict(width=1920,height=1080))
        await g.goto('http://127.0.0.1:8099/tools/lesson/lesson.html'+Q); await g.evaluate('document.fonts.ready'); await g.evaluate('Promise.all([...document.images].map(i=>i.decode().catch(()=>0)))'); await g.wait_for_timeout(1500)
        for k in range((N+C-1)//C):
            f=f'{OUT}/p{k:02}.mp4'
            if k%2!=W or os.path.exists(f): continue
            t0=time.time(); tmp=f'{OUT}/tmp{k:02}.mp4'
            e=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-vf','scale=out_range=tv:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-color_range','tv','-c:v','libx264','-crf','18','-preset','veryfast',tmp],stdin=subprocess.PIPE)
            last=None;d=0
            for n in range(k*C,min(N,k*C+C)):
                ch=await g.evaluate('t=>render(t)',n/FPS)
                if ch or last is None: last=await g.screenshot(type='jpeg',quality=92); d+=1
                e.stdin.write(last)
            e.stdin.close()
            if e.wait()==0: os.rename(tmp,f)
            print(k,d,round(time.time()-t0),flush=True)
        await b.close()
asyncio.run(main())
