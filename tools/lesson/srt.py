import json,re
w=[list(x) for x in json.load(open('w3.json'))]
o=[]
R={(56,58):{'все':'всё'},(122,123):{'Все,':'Всё,'},(123.1,123.4):{'чем':'чём'},(250,251):{'все':'всё'},(335,336):{'все':'всё'},(380,381):{'все':'всё'},(9.5,9.7):{'с':'с','трём':'трём'},(132,134):{'зайдет':'зайдёт'},(171,173):{'красиво':'«красиво','современно.':'современно».'},(235,237):{'сделай':'«сделай','красивее.':'красивее».'},(252,255):{'увеличь':'«Увеличь','разделами.':'разделами».'},(281,285):{'Нравятся':'«Нравятся','копируй.':'копируй».'},(320,324):{},(327,329):{'верни':'верни','ее':'её'},(339,340):{'ее':'её'},(338,339):{'остается':'остаётся'},(334,336):{'исправить':'«Исправить','Claude':'Claude»'},(157,161):{'Если':'«Если','меня.':'меня».'},(324,325):{},(325.2,325.4):{'на':'«на'},(328.1,328.3):{'место.':'место».'}}
i=0
while i<len(w):
    a,b,t=w[i]
    if abs(a-8.5)<.06 and t=='вы': o.append([8.0,a,'Сегодня'])
    if t=='лод': i+=1; o[-1][2]='Claude' if o[-1][2]=='к' else o[-1][2]; i+=0; continue
    if t=='TapCloud' and w[i+1][2]=='dev.': o.append([a,w[i+1][1],'tapcloud.dev.']); i+=2; continue
    for (x,y),m in R.items():
        if x<=a<=y: t=m.get(t,t)
    if t=='место.' and 328<a<328.6: t='место».'
    o.append([a,b,t]); i+=1
def fx(t0,a,b):
    z=min((q for q in o if q[2]==a),key=lambda q:abs(q[0]-t0)); assert abs(z[0]-t0)<1,(a,z); z[2]=b
fx(250,'сайта.','сайта:');fx(283.9,'этому.','этому,');fx(341.4,'безопасности','безопасности:');fx(235,'пишите,','пишите');fx(279.5,'нравится','нравится,');fx(25.2,'разберёмся','разберёмся,');fx(251.9,'Попросите,','Попросите:');fx(33.8,'сайта,','сайта:')
o.remove(min((q for q in o if q[2]=='с'),key=lambda q:abs(q[0]-9.6)));o.remove(min((q for q in o if q[2]=='В'),key=lambda q:abs(q[0]-307.7)))
# сөйлем шегінде бөлу, жол 42 таңбаға дейін
L=[];c=[]
def flush():
    global c
    if c: L.append(c); c=[]
for k,x in enumerate(o):
    c.append(x); s=' '.join(z[2] for z in c)
    end=re.search(r'[.!?]»?$',x[2]); nxt=o[k+1] if k+1<len(o) else None
    if (end and len(s)>10) or (nxt and nxt[0]-x[1]>.7) or (len(s)>52 and x[2].endswith(',')) or (nxt and len(s)+len(nxt[2])>78): flush()
flush()
f=lambda t:f"{int(t//3600):02}:{int(t//60)%60:02}:{int(t%60):02},{int(round(t%1*1000))%1000:03}"
out=[]
for n,c in enumerate(L):
    s=' '.join(z[2] for z in c); e=min(max(c[-1][1]+.3,c[0][0]+1),L[n+1][0][0]-.03 if n+1<len(L) else 392.3)
    if len(s)>42:
        p=min((m.start() for m in re.finditer(' ',s)),key=lambda q:abs(q-len(s)/2)); s=s[:p]+'\n'+s[p+1:]
    out.append(f"{n+1}\n{f(c[0][0])} --> {f(e)}\n{s}\n")
open('out/s.srt','w').write('\n'.join(out)); print('\n'.join(out))
