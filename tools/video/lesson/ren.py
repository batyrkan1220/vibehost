import sys,subprocess
from playwright.sync_api import sync_playwright
l,m=sys.argv[1:3]
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={"width":540,"height":820},device_scale_factor=1 if m=="s" else 2); er=[]; g.on("pageerror",lambda e:er.append(str(e)))
    g.goto(f"file:///tmp/w/les/{l}.html"); g.evaluate("()=>document.fonts.ready"); print(er)
    if m=="s":
        import json
        ts=[float(x) for x in sys.argv[3].split(",")] if len(sys.argv)>3 and sys.argv[3]!="all" else g.evaluate("[...cuts,DUR].slice(1).map(x=>x-.35)")
        subprocess.run("rm -f s_*.jpg",shell=True)
        for i,t in enumerate(ts): g.evaluate("t=>render(t)",t); g.screenshot(path=f"s_{i:03}.jpg",type="jpeg",quality=85)
        # тасып кеткен элементтер
        print(len(ts),g.evaluate("""()=>{const o=[];for(const x of SS){render(x.e<1e5?x.e-.3:DUR-.3);for(const e of x.n.querySelectorAll('.k,.cd,.st,.pill,.big,h2,h3,.f div,.me,.sheet,.bx')){if(getComputedStyle(e).display=='none'||e.closest('.site'))continue;const r=e.getBoundingClientRect(),P=x.n.getBoundingClientRect();if(r.right>P.right+1||r.left<P.left-1||e.scrollWidth>e.clientWidth+2||(r.bottom>P.bottom+2&&!e.closest('.in')))o.push([x.p,Math.round(x.t),e.className,e.textContent.slice(0,30),Math.round(r.bottom-P.bottom)])}}return o}"""))
    else:
        a,z,out=int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]; f=subprocess.Popen(["ffmpeg","-y","-v","error","-f","image2pipe","-framerate","30","-c:v","mjpeg","-i","-","-vf","scale=out_range=tv,format=yuv420p","-c:v","libx264","-crf","24","-preset","veryfast","-g","90",out+".tmp.mp4"],stdin=subprocess.PIPE)
        last=None;k=0
        for n in range(a,z):
            s=g.evaluate("t=>render(t)",n/30)
            if s!=last: j=g.screenshot(type="jpeg",quality=92);last=s;k+=1
            f.stdin.write(j)
        f.stdin.close(); assert f.wait()==0; import os; os.rename(out+".tmp.mp4",out); print(out,z-a,k)
