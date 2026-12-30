import json,re,sys,subprocess,difflib
l,files=sys.argv[1],sys.argv[2:]
seg=json.load(open(l+".json")); raw=open(f"/tmp/w/el/{l}.txt").read()
parts=[re.sub(r"\[[^\]]*\]","",p).strip() for p in raw.split("===")]
drop={"kk":"Менің атым Батырхан.","ru":"Меня зовут Батырхан."}[l]
sents=[]
for pi,p in enumerate(parts,1):
    i=0
    for s in re.split(r"(?<=[.!?…])[»]?\s+",p.replace(drop,"")):
        s=s.strip()
        if s: sents.append([pi,i,s]);i+=1
norm=lambda t:re.sub(r"[^\wәғқңөұүһі]","",t.lower().replace("ё","е")
  .replace("tapcloud","тапклауд").replace("tabcloud","тапклауд").replace("claude","клод").replace("whatsapp","ватсап").replace("google","гугл").replace("safari","сафари").replace("chrome","хром").replace("cloud","клод"))
A="";At=[]
for a,z,t in seg:
    n=norm(t)
    for k in range(len(n)): A+=n[k];At.append(a+(z-a)*k/len(n))
At.append(seg[-1][1])
B="";start=[]
for s in sents: start.append(len(B));B+=norm(s[2])
m=difflib.SequenceMatcher(None,A,B,autojunk=False).get_matching_blocks()
pts=[(b.b+k,At[b.a+k]) for b in m if b.size>=3 for k in range(b.size)]
import bisect
xs=[p[0] for p in pts]
def tm(c):
    i=bisect.bisect_left(xs,c)
    if i<len(xs) and xs[i]==c:return pts[i][1]
    if i==0:return pts[0][1]
    if i==len(xs):
        return None if c-xs[-1]>25 else pts[-1][1]+(c-xs[-1])*.065
    (c0,t0),(c1,t1)=pts[i-1],pts[i]; return t0+(t1-t0)*(c-c0)/(c1-c0)
off=0;sil=[]
for f in files:
    e=subprocess.run(["ffmpeg","-i",f,"-af","silencedetect=noise=-34dB:d=0.10","-f","null","-"],capture_output=True,text=True).stderr
    sil+=[off+float(v) for v in re.findall(r"silence_end: ([-\d.]+)",e)]
    off+=float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",f],capture_output=True,text=True).stdout)
segs=[s[0] for s in seg]; out=[]
for (p,i,s),c in zip(sents,start):
    t=tm(c)
    if t is None: continue
    q=min(segs+sil,key=lambda v:abs(v-t)); hit=abs(q-t)<.8; T=q if hit else t
    if out and T<=out[-1][3]+.15: T=max(t,out[-1][3]+.3)
    cov=sum(1 for x in xs[bisect.bisect_left(xs,c):bisect.bisect_left(xs,c+len(norm(s)))])/max(1,len(norm(s)))
    out.append([p,i,s,round(max(0,T),2),round(cov,2),hit])
json.dump({"dur":off,"s":out},open(f"{l}.t.json","w"),ensure_ascii=False,indent=0)
print(len(out),"/",len(sents),off); print("low:"); [print(*o) for o in out if o[4]<.55 or not o[5]]
# сөз уақыты мен субтитр
def brand(t):
    R=[("тапклауд точка дев","tapcloud.dev"),("Подключите Клод","Подключите Claude"),("Добавить Тап Клауд в Клод","Добавить TapCloud в Claude"),("ДҰРЫС","дұрыс"),("БІТКЕН ЖОҚ","біткен жоқ"),("БІРІНШІ","бірінші"),("ҚАЗІР","қазір"),("ПРАВИЛЬНО","правильно"),("НЕ ВСЁ","не всё"),("ПЕРВЫЙ","первый"),("СЕЙЧАС","сейчас"),("зип-архив","ZIP-архив"),("зип архив","ZIP архив"),("Антропик","Anthropic")]
    if l=="kk":
        t=re.sub(r"Тап Клауд(қа|тың|ты|та)?\b",lambda m:"TapCloud"+("-"+m[1] if m[1] else ""),t) if "Добавить" not in t else t
        t=re.sub(r"\bКлод(қа|тың|ты|та)\b",r"Claude-\1",t); R+=[("Ватсаптағыдай","WhatsApp-тағыдай"),("Ватсабы","WhatsApp-ы"),("Инстаграм","Instagram"),("Хромда","Chrome-да"),("Сафари","Safari"),("Гугл","Google")]
    else: R+=[("Инстаграма","Instagram"),("Инстаграм","Instagram"),("Сафари или Хроме","Safari или Chrome"),("Ватсапе","WhatsApp"),("Гугл","Google")]
    for a,b in R: t=t.replace(a,b)
    t=t.replace("Тап Клауд","TapCloud").replace("Ватсап","WhatsApp"); t=re.sub(r"\bКлод[аеу]?\b","Claude",t); return t
words=[];caps=[]
end=[o[3] for o in out[1:]]+[off]
idx={(s[0],s[1]):c for s,c in zip(sents,start)}
for o,e in zip(out,end):
    p,i,s,T0=o[:4]; c=idx[(p,i)]; last=T0; ws=[]
    for w in s.split():
        n=norm(w); t=tm(c); c+=len(n)
        if t is None: t=last+.3
        t=T0 if not ws else min(max(t,last+.05),e-.1); last=t; ws.append([w,round(t,2)])
    words+= [[p,w,t] for w,t in ws]
    # субтитр бөлу
    def split(ws):
        t=" ".join(w for w,_ in ws)
        if len(brand(t))<=58 or len(ws)<4: return [ws]
        L=len(t);best=None;k=0
        for j in range(1,len(ws)):
            k+=len(ws[j-1][0])+1
            if re.search(r"(Тап|точка|в|и|на|не|WhatsApp|«Не|1|TapCloud)$",ws[j-1][0]): continue
            sc=abs(k-L/2)-(14 if ws[j-1][0][-1] in ",:;»" else 0)
            if best is None or sc<best[0]: best=(sc,j)
        return split(ws[:best[1]])+split(ws[best[1]:])
    for g in split(ws): caps.append([g[0][1],brand(" ".join(w for w,_ in g))])
json.dump({"dur":off,"words":words,"caps":caps},open(f"{l}.d.json","w"),ensure_ascii=False)
