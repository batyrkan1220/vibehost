import numpy as np, wave
SR=44100; D=30.5; N=int(SR*D); L=np.zeros(N); R=np.zeros(N); rng=np.random.default_rng(3)
def add(t,s,g=1,pan=0):
    i=int(t*SR); s=s[:max(0,N-i)]; L[i:i+len(s)]+=s*g*(1-max(0,pan)); R[i:i+len(s)]+=s*g*(1+min(0,pan))
T=lambda d:np.arange(int(d*SR))/SR
f=lambda m:440*2**((m-69)/12)
def pluck(m,d=.9): t=T(d); return (np.sin(2*np.pi*f(m)*t)+.35*np.sin(4*np.pi*f(m)*t)*np.exp(-t*9)+.12*np.sin(6*np.pi*f(m)*t)*np.exp(-t*14))*np.exp(-t*4.5)*np.minimum(1,t/.004)
def pad(ms,d): 
    t=T(d); s=sum(np.sin(2*np.pi*f(m)*(1+k)*t+m) for m in ms for k in (-.0015,.0015)); return s*np.minimum(1,t/.5)*np.minimum(1,(d-t)/.5)
def kick(): t=T(.28); return np.sin(2*np.pi*(48*t+9*(1-np.exp(-t*30))))*np.exp(-t*13)
def noise(d,k): t=T(d); x=rng.standard_normal(len(t)); x=np.diff(x,prepend=0); return x*np.exp(-t*k)
def thud(): t=T(.4); return np.sin(2*np.pi*(62*t+6*(1-np.exp(-t*40))))*np.exp(-t*11)+.12*noise(.4,45)
def whoosh(d=.6): t=T(d); x=np.cumsum(rng.standard_normal(len(t))); x-=np.convolve(x,np.ones(200)/200,'same'); return x/abs(x).max()*np.sin(np.pi*t/d)**2
# кіріспе: терілген код
for i in range(26): add(.4+i*.063+rng.uniform(0,.012),noise(.03,170),.10,rng.uniform(-.4,.4))
add(0,pad([45,52],7.6),.035); add(2.15,pluck(57),.22); add(2.35,pluck(56),.18)
for i in range(6): add(4.1+i*.42+.33,thud(),.55+.05*i)
add(7.0,whoosh(.75),.22); add(7.72,thud(),.8)
b=60/104; ch=[[57,60,64,67],[53,57,60,64],[48,55,60,64],[55,59,62,67]]; t0=7.75; n=0
while t0+n*b<28.9:
    t=t0+n*b; c=ch[(n//4)%4]
    if n%4==0: add(t,pad([x for x in c],b*4+.4),.026); add(t,pad([c[0]-12],b*4+.2),.055)
    if n>=4: add(t,kick(),.42); add(t+b/2,noise(.05,90),.05)
    for k in (0,.5): add(t+b*k,pluck(c[(n*2+int(k*2))%4]+12),.085,(-.35 if k else .35))
    n+=1
add(29.0,pad([48,55,60,64],1.5),.05); add(29.0,pluck(72,1.4),.14)
for i in range(18): add(12.2+i*.08+rng.uniform(0,.012),noise(.03,170),.09)
add(13.95,pluck(79,.5),.13)
for a in (15.2,18.85): add(a,whoosh(.95),.15)
for i,m in enumerate((72,76,79)): add(16.72+i*.5,pluck(m,.7),.17)
add(21.32,noise(.04,120),.2); add(21.72,pluck(76,.8),.17); add(21.82,pluck(84,1),.17)
add(22.95,whoosh(.55),.2); add(26.95,whoosh(.55),.2)
for i in range(6): add(24.75+.36*i,noise(.025,170),.10)
x=np.stack([L,R],1); x=np.tanh(x*1.25); fo=np.minimum(1,(D-np.arange(N)/SR)/.6)[:,None]; x*=fo; x*=.82/abs(x).max()
w=wave.open('a.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x*32767).astype('<i2').tobytes())
