# ZIP туралы сөйлемдерді дауыстан да, мәтіннен де алып тастау
import json,sys,subprocess
l=sys.argv[1]; files=sys.argv[2:]; A,B={"kk":("Клод қоя алмаса","Бесіншісі: Ватсап"),"ru":("Если Клод не сможет","Пятое: кнопка")}[l]
d=json.load(open(l+".d.json")); W=d["words"]; txt=[w[1] for w in W]
def find(q):
    q=q.split()
    return next(i for i in range(len(txt)) if [x.strip(',.:') for x in txt[i:i+len(q)]]==[x.strip(',.:') for x in q] and W[i][0]==8)
i,j=find(A),find(B); s,e=W[i][2]-.06,W[j][2]-.06; dl=e-s; print(l,"қиылды",round(s,2),round(e,2)," ".join(txt[i:j]))
d["words"]=W[:i]+[[p,w,round(t-dl,2)] for p,w,t in W[j:]]
d["caps"]=[c for c in d["caps"] if c[0]<s]+[[round(t-dl,2),x] for t,x in d["caps"] if t>=e]; d["dur"]-=dl
json.dump(d,open(l+".d.json","w"),ensure_ascii=False)
n=len(files); subprocess.run(["ffmpeg","-y","-v","error",*sum([["-i",f] for f in files],[]),"-filter_complex","".join(f"[{k}:a]" for k in range(n))+f"concat=n={n}:v=0:a=1,asplit[x][y];[x]atrim=0:{s},afade=t=out:st={s-.04}:d=0.04[p];[y]atrim={e},asetpts=PTS-STARTPTS,afade=t=in:d=0.02[q];[p][q]concat=n=2:v=0:a=1[o]","-map","[o]",l+".voice.wav"],check=True)
