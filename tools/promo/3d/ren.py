import asyncio,sys,subprocess,os
from playwright.async_api import async_playwright
who=int(sys.argv[1]); N=1065; CH=71
VF="format=gbrp,scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p"
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"])
        g=await b.new_page(viewport=dict(width=1080,height=1920)); await g.goto("http://localhost:8123/main.html"); await g.wait_for_function("window.ok")
        for t in(1,12,26): await g.evaluate(f"seek({t})")
        for c in range(who,15,2):
            o=f"s{c:02d}"
            if os.path.exists(o+".mp4"): continue
            ff=subprocess.Popen(["ffmpeg","-y","-loglevel","error","-f","image2pipe","-framerate","30","-c:v","mjpeg","-i","-","-vf",VF,"-c:v","libx264","-crf","12","-preset","ultrafast",o+".tmp.mp4"],stdin=subprocess.PIPE)
            for f in range(c*CH,(c+1)*CH):
                await g.evaluate(f"seek({f/30})"); ff.stdin.write(await g.screenshot(type="jpeg",quality=94))
            ff.stdin.close(); assert ff.wait()==0; os.rename(o+".tmp.mp4",o+".mp4"); print(o,flush=True)
        await b.close()
asyncio.run(main())
