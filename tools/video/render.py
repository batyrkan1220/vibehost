"""Нұсқаулық видеосын салады. Домен не атау өзгерсе, қайта іске қосыңыз:
python3 tools/video/render.py --brand TapCloud --host tapcloud.dev --site zayavki.tapcloud.site
Керегі: pip install playwright, Chrome және ffmpeg."""
import argparse, asyncio, pathlib, subprocess, urllib.parse
from playwright.async_api import async_playwright

a = argparse.ArgumentParser()
a.add_argument("--brand", default="TapCloud"); a.add_argument("--host", default="tapcloud.dev"); a.add_argument("--site", default="zayavki.tapcloud.site")
a.add_argument("--stills", help="видео орнына осы секундтардағы кадрлар: 2,7,12"); a.add_argument("--chrome", default="/usr/bin/google-chrome")
A = a.parse_args()
here = pathlib.Path(__file__).resolve().parent
out = here.parent.parent / "public" / "video"
FPS = 30

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=A.chrome, args=["--no-sandbox"])
        g = await b.new_page(viewport={"width": 960, "height": 540}, device_scale_factor=2)
        await g.goto((here / "connect.html").as_uri() + "?" + urllib.parse.urlencode({"brand": A.brand, "host": A.host, "site": A.site}))
        await g.evaluate("document.fonts.ready")
        async def frame(t, **k):
            await g.evaluate("t => render(t)", t)
            return await g.screenshot(type="jpeg", quality=92, **k)
        if A.stills:
            for i, t in enumerate(A.stills.split(",")): await frame(float(t), path=f"/tmp/still{i:02}.jpg")
            return await b.close()
        dur = await g.evaluate("DUR")
        tmp = out / "tmp.mp4"
        ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-", "-vf", "scale=out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "25", "-preset", "slow", "-movflags", "+faststart", str(tmp)], stdin=subprocess.PIPE)
        for i in range(int(dur * FPS)): ff.stdin.write(await frame(i / FPS))
        ff.stdin.close()
        assert ff.wait() == 0
        tmp.rename(out / "connect.mp4")
        await frame(27.5, path="/tmp/connect.jpg")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", "/tmp/connect.jpg", "-vf", "scale=1600:900", "-quality", "74", str(out / "connect.webp")], check=True)
        await b.close()
asyncio.run(main())
