import sys,json,numpy as np,wave,subprocess
from playwright.sync_api import sync_playwright
l=sys.argv[1]; files=sys.argv[2:]
with sync_playwright() as p:
    g=p.chromium.launch().new_page(); g.goto(f"file:///tmp/w/les/{l}.html"); g.wait_for_timeout(300); e=g.evaluate("({d:DUR,t:taps,y:types,c:cuts,p:pops})")
src=open('/tmp/w/toi/snd.py').read().split("t=26.3")[0].replace("62.7",str(e["d"])); exec(src)
for a in e["t"]: add(a,tap(),.2)
for a,b in e["y"]:
    while a<b and b<9e4: add(a,key(),.022); a+=.1+rng.random()*.05
for a in e["c"][1:]: add(a,who(),.07)
for a in e["p"]:
    if a<9e4: add(a,pop(560),.05)
w=wave.open(l+'.fx.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(sr);w.writeframes((np.clip(o,-1,1)*32767).astype(np.int16).tobytes());w.close()
open(l+".a.txt","w").write("".join(f"file '{f}'\n" for f in files))
n=len(files); inp=sum([["-i",f] for f in files],[])
subprocess.run(["ffmpeg","-y","-v","error",*inp,"-i",l+".fx.wav","-filter_complex","".join(f"[{i}:a]aresample=48000[a{i}];" for i in range(n))+"".join(f"[a{i}]" for i in range(n))+f"concat=n={n}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000,apad[v];[{n}:a]anull[f];[v][f]amix=inputs=2:duration=shortest:normalize=0,alimiter=limit=0.95[o]","-map","[o]","-t",str(e["d"]),"-c:a","aac","-b:a","96k","-ac","1",l+".m4a"],check=True); print(l,e["d"])
