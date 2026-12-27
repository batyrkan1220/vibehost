import asyncio,subprocess
from playwright.async_api import async_playwright
async def main():
    ff=subprocess.Popen("ffmpeg -y -loglevel error -f image2pipe -framerate 30 -c:v png -i - -c:v qtrle cap.mov".split(),stdin=subprocess.PIPE)
    async with async_playwright() as p:
        b=await p.chromium.launch(); g=await b.new_page(viewport=dict(width=1080,height=760)); await g.goto("http://localhost:8123/cap.html"); await g.wait_for_function("window.ok"); await g.wait_for_timeout(300)
        for f in range(1065): await g.evaluate(f"seek({f/30})"); ff.stdin.write(await g.screenshot(omit_background=True))
        await b.close()
    ff.stdin.close(); print(ff.wait())
asyncio.run(main())
