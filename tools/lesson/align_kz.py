import torch,torchaudio,wave,numpy as np,re,json
torch.set_num_threads(2)
B=torchaudio.pipelines.MMS_FA; m=B.get_model(with_star=False).eval(); D=B.get_dict(star=None)
w=wave.open('a.wav');X=torch.from_numpy(np.frombuffer(w.readframes(-1),'<i2').astype('float32')/32768)
H=320;C=20*16000;P=2*16000;E=[]
with torch.inference_mode():
    for s in range(0,len(X),C):
        a=max(0,s-P);b=min(len(X),s+C+P);e,_=m(X[None,a:b]);k=(s-a)//H;n=(min(C,len(X)-s))//H;E.append(e[0,k:k+n])
E=torch.log_softmax(torch.cat(E),-1);torch.save(E,'E.pt')
T=dict(zip('абвгғдеёжзийклмнңоөпрстуұүфхһцчшщыіьъэюяәқ',['a','b','v','g','g','d','e','yo','zh','z','i','y','k','l','m','n','n','o','o','p','r','s','t','u','u','u','f','kh','h','ts','ch','sh','shch','y','i','','','e','yu','ya','a','q']))
def rom(t):
    t=t.lower().replace('tapcloud.dev','тапклауднуктедев').replace('tapcloud','тапклауд').replace('claude','клод').replace('whatsapp','уатсап')
    return ''.join(T.get(c,c if c in 'abcdefghijklmnopqrstuvwxyz' else '') for c in t)
W=open('text.txt').read().split();R=[rom(x) for x in W]
tok=torch.tensor([[D[c] for r in R for c in r]])
al,sc=torchaudio.functional.forced_align(E[None],tok,blank=0);sp=torchaudio.functional.merge_tokens(al[0],sc[0].exp())
i=0;O=[]
for t,r in zip(W,R):
    q=sp[i:i+len(r)];i+=len(r);O.append([round(q[0].start*.02,2),round(q[-1].end*.02,2),t,round(sum(z.score*len(z) for z in q)/sum(len(z) for z in q),2)])
json.dump(O,open('w.json','w'),ensure_ascii=False)
print('low',[x for x in O if x[3]<.35]);print(' '.join(f"{a:.1f}|{t}" for a,b,t,s in O))
