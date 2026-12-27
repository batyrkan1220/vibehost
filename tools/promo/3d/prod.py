import asyncio,time
from playwright.async_api import async_playwright
I=[("dress","#e4572e","#ffe0d2"),("hoodie","#2f5d8a","#dbe8f5"),("tee","#f4b942","#fff0cc"),("coat","#8a5a3c","#f1e3d6"),("pants","#4d6b4a","#dfead9"),("tee","#1b1b1f","#e8e8ec"),("hoodie","#c94f7c","#fbdfe9")]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]); g=await b.new_page(viewport=dict(width=600,height=720)); g.on("console",lambda m:print(m.text[:200])); g.on("pageerror",lambda e:print("ERR",e))
        await g.goto("http://localhost:8123/prod.html")
        await g.wait_for_function("window.ok")
        for n,(k,c,bg) in enumerate(I):
            t=time.time(); await g.evaluate(f"shot('{k}','{c}','{bg}')"); await g.screenshot(path=f"pr{n}.jpg",type="jpeg",quality=92); print(n,round(time.time()-t,2))
        await b.close()
asyncio.run(main())
