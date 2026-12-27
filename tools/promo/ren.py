import asyncio,sys,subprocess
from playwright.async_api import async_playwright
a,b,o=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
async def main():
    ff=subprocess.Popen(f"ffmpeg -y -loglevel error -f image2pipe -framerate 30 -c:v mjpeg -i - -vf format=gbrp,scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p -c:v libx264 -crf 18 -preset veryfast -colorspace bt709 -color_primaries bt709 -color_trc bt709 {o}.tmp.mp4".split(),stdin=subprocess.PIPE)
    async with async_playwright() as p:
        br=await p.chromium.launch(); g=await br.new_page(viewport=dict(width=1080,height=1920)); await g.goto("file:///home/claude/promo/v.html"); await g.evaluate("document.fonts.ready"); await g.evaluate("seek(20)"); await g.wait_for_timeout(500)
        for f in range(a,b):
            await g.evaluate(f"seek({f/30})"); ff.stdin.write(await g.screenshot(type="jpeg",quality=92))
        await br.close()
    ff.stdin.close(); assert ff.wait()==0; subprocess.run(["mv",o+".tmp.mp4",o+".mp4"])
asyncio.run(main())
