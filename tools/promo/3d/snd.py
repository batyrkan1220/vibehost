import numpy as np, wave, subprocess
exec(open('/home/claude/promo/snd.py').read().split("# кіріспе")[0].replace("D=30.5","D=36"))
def mar(m,d=.5,g=1): t=T(d); return (np.sin(2*np.pi*f(m)*t)*np.exp(-t*9)+.3*np.sin(2*np.pi*f(m)*3.93*t)*np.exp(-t*28))*g*np.minimum(1,t/.002)
def popn(a=500,b=1100,d=.09): t=T(d); fr=a+(b-a)*t/d; return np.sin(2*np.pi*np.cumsum(fr)/SR)*np.sin(np.pi*t/d)**.7
M=np.zeros((N,2)); 
# музыка: 112 bpm, маримба, жұмсақ бас
b=60/112; ch=[[60,64,67,72],[57,60,64,69],[65,69,72,77],[55,59,62,67]]; pt=[0,2,1,3,2,1,3,2]; n=0
while n*b/2<35:
    t=n*b/2; c=ch[(n//16)%4]; intro=t<2.4; drop=4.7<t<10.75
    if not drop or n%2==0: add(t,mar(c[pt[n%8]]+(12 if n%16 in(6,14) else 0),.5),.11 if not intro else .08,.35*(-1)**n)
    if n%2==0 and not intro and not drop: add(t,kick(),.34)
    if n%2==1 and not drop: add(t,noise(.035,120),.05,.2)
    if n%4==2 and t>10.8: add(t,noise(.12,38),.055,-.1)
    if n%8==0: add(t,pad([c[0]-24],b*4),.05 if not drop else .03); add(t,pad(c[:3],b*4+.3),.014)
    n+=1
mL,mR=L.copy(),R.copy(); L[:]=0; R[:]=0
S=lambda t,g=.2:add(t,popn(),g)
add(.05,whoosh(.5),.2)
for i in range(7): add(.4+i*.09,popn(600+i*60,1100+i*70),.09)
add(1.75,whoosh(.7),.2)
for a in(0,.12,.24,.36,.55,.74,.88,1.05): add(2.65+a*1.12+.33,thud(),.3); add(2.65+a*1.12+.33,popn(300,700,.06),.08)
add(4.75,popn(900,260,.5),.12)
for t in(6.75,7.75,8.95): add(t,popn(450,900),.17)
add(9.8,whoosh(1),.3); add(10.85,thud(),1.1); add(10.85,kick(),.8); add(10.9,noise(.5,9),.05)
for i in range(5): add(11.2+i*.08,popn(700+i*90,1200+i*90,.06),.07)
for i in range(9): add(12.1+i*.09,noise(.02,220),.12)
add(14.1,thud(),.55); add(14.1,mar(84),.12); add(14.65,popn(),.16)
add(16.15,whoosh(.45),.16); add(16.5,thud(),.5); add(16.98,noise(.05,110),.5); add(16.98,mar(91,.8),.15); add(17.05,pad([79,84,88],1.2),.018)
add(18.55,whoosh(.55),.2)
r=np.random.default_rng(5)
for i in range(29): add(21.5+i*.0465+r.uniform(0,.01),noise(.025,190),.13)
add(23.05,popn(500,1500,.13),.22); add(23.35,whoosh(.4),.2)
add(23.6,thud(),.9)
for i,m_ in enumerate((72,76,79,84,88)): add(23.62+i*.055,mar(m_,1),.17)
add(23.64,noise(.7,7),.06)
add(24.2,mar(91,.7),.08)
for i in range(6): add(24.6+i*.62,popn(520+i*50,980+i*50,.07),.08)
add(25.05,whoosh(.5),.16); add(26.95,whoosh(.5),.12); add(27.75,popn(700,1200),.15)
for i,m_ in enumerate((84,88)): add(27.92+i*.1,mar(m_,.7),.15)
add(28.55,whoosh(.5),.16); add(29.13,mar(72,1),.18); add(29.13,mar(79,1),.14)
add(30.05,popn(),.17); add(30.75,whoosh(.45),.14); add(32.2,thud(),.6)
for i,m_ in enumerate((67,72,76,79)): add(32.2+i*.07,mar(m_,1),.13)
for i,m_ in enumerate((72,79,84,88,91)): add(33.65+i*.06,mar(m_,1.6),.15)
add(33.95,popn(),.14)
subprocess.run('ffmpeg -y -loglevel error -i vo.mp3 -af "highpass=f=70,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=1.6,loudnorm=I=-15.5:TP=-1.5:LRA=5" -ar 44100 -ac 1 vn.wav'.split(' -af ')[0].split()+['-af','highpass=f=70,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=1.6,loudnorm=I=-15.5:TP=-1.5:LRA=5','-ar','44100','-ac','1','vn.wav'],check=True)
w=wave.open('vn.wav'); v=np.frombuffer(w.readframes(-1),'<i2')/32768.; V=np.zeros(N); c=int(26.73*SR); a=int(.5*SR); V[a:a+c]+=v[:c]; q=v[c:]; o=int((26.73+2.2)*SR); q=q[:N-o]; V[o:o+len(q)]+=q
e=np.convolve(np.abs(V[::441]),np.ones(25)/25,'same'); e=np.repeat(np.minimum(1,e/.05),441)[:N]; e=np.pad(e,(0,N-len(e))); duck=1-.5*e
fo=np.minimum(1,(35.5-np.arange(N)/SR)/.9).clip(0)
x=np.stack([(mL*duck*1.15+L*.9*(1-.25*e))*fo+V,(mR*duck*1.15+R*.9*(1-.25*e))*fo+V],1)
x=np.tanh(x*.98/.95)*.95; x*=.9/max(.9,abs(x).max()); x=x[:int(35.5*SR)]
w=wave.open('a.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x*32767).astype('<i2').tobytes())
def lv(y,m): return 20*np.log10(np.sqrt((y[m]**2).mean())+1e-9)
m=e>.9; print('voice dB',lv(V,m),'music+fx under voice',lv((mL*duck*1.15+L*.675),m))
