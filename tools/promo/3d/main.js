import {THREE,cl,P,out,io,back,lerp,M,mesh,box,G,slab,canvasTex,label,wear,setup,sun} from './lib.js';
const W=1080,H=1920,{r,s}=setup(W,H),V3=THREE.Vector3,cam=new THREE.PerspectiveCamera(27,W/H,.1,200);s.add(cam);cam.setViewOffset(W,H,0,-120,W,H);
s.background=canvasTex(64,512,(x,w,h)=>{const g=x.createLinearGradient(0,0,0,h);g.addColorStop(0,'#c9f3dc');g.addColorStop(.5,'#8fdcb4');g.addColorStop(1,'#56b98a');x.fillStyle=g;x.fillRect(0,0,w,h)});
const L=sun(s,-7,13,8,2.1,9,2048);s.add(new THREE.HemisphereLight(0xffffff,0x9fe0bf,.55));
const floor=new THREE.Mesh(new THREE.PlaneGeometry(80,80),new THREE.ShadowMaterial({color:0x0c4a30,opacity:.32}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;s.add(floor);const blob=new THREE.Mesh(new THREE.PlaneGeometry(9,9),new THREE.MeshBasicMaterial({map:canvasTex(256,256,(x)=>{const g=x.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,'rgba(8,60,40,.55)');g.addColorStop(1,'rgba(8,60,40,0)');x.fillStyle=g;x.fillRect(0,0,256,256)}),transparent:true,depthWrite:false}));blob.rotation.x=-Math.PI/2;blob.position.y=-3.6;s.add(blob);
const INK=0x15181a,WH=0xfffaf2,CO=0xff6b4a,GR=0x2fbf7a;
const show=(o,p)=>{o.visible=p>.001;o.scale.setScalar(Math.max(.001,p))};
/* ---- Жер: TapCloud тақтасы, логотип сияқты екі қабат ---- */
const land=G(s),top=G(land),low=G(land,0,-1.15,0);
slab(6.6,6.6,.62,.95,M(INK,.42,.35),0,0,0,top,.09);slab(6.6,6.6,.62,.95,M(INK,.42,.35),0,0,0,low,.09);
const lawn=slab(6.05,6.05,.16,.75,M(0x3fa656,.95),0,.6,0,top,.05);
const leds=[];for(const g of [top,low])for(const side of [0,1]){const q=G(g);q.rotation.y=side?Math.PI/2:0;for(let i=0;i<9;i++)for(let j=0;j<2;j++){const m=new THREE.MeshStandardMaterial({color:0x0b2a1c,emissive:0x5cffae,emissiveIntensity:0});const b=box(.1,.1,.04,m,(side?1:-1)*(-2.2+i*.19)*(side?1:-1)*1,.24+j*.17,3.3,q,.02);b.castShadow=false;leds.push([m,i*2.3+j*5+side*3+(g===low?7:0)])}
 for(let i=0;i<7;i++){const b=box(.09,.3,.04,M(0x33383b,.5,.4),.9+i*.17,.32,3.3,q,.02);b.castShadow=false}}
const brand=[];for(const side of [0,1]){const l=label(1.7,.4,'tapcloud',{s:.86,em:.75,ls:-4});l.position.set(side?0:0,.33,3.312);const q=G(top);q.rotation.y=side?Math.PI/2:0;l.position.x=0;q.add(l);brand.push(l)}
// жол
const pathG=G(top);for(let i=0;i<5;i++)slab(1.05,.42,.07,.16,M(0xf3ead9,.9),0,.74,1.62+i*.33*1.0,pathG,.03);
const tree=(x,z,k,c=0x37a35a)=>{const g=G(top,x,.74,z);mesh(new THREE.CylinderGeometry(.07,.1,.5,10),M(0x8a5a3c,.9),0,.25,0,g);mesh(new THREE.IcosahedronGeometry(.46,3),M(c,.9),0,.82,0,g);mesh(new THREE.IcosahedronGeometry(.32,3),M(c,.9),.12,1.25,.05,g);g.k=k;return g};
const trees=[tree(-2.45,-2.2,1),tree(2.5,-2.3,1.15,0x2f9455),tree(-2.55,1.9,.8,0x55b765)];
/* ---- Үй ---- */
const house=G(s),plate=G(house);
// браузер терезесі: тік тұрады, сосын еденге айналады
const web=G(s);slab(3.4,2.9,.16,.2,M(0xffffff,.5),0,0,0,web,.03);slab(3.4,.44,.18,.1,M(0x23282b,.5),0,0,-1.23,web,.03);[0xff6b4a,0xffc24a,0x5cd98f].forEach((c,i)=>mesh(new THREE.SphereGeometry(.065,16,12),M(c,.4),-1.48+i*.2,.2,-1.23,web));
const bl=[[-.72,-.42,1.55,.95,0xffc9b8],[.85,-.62,1.2,.2,0xd8dde0],[.85,-.3,1.2,.2,0xd8dde0],[.6,.05,.72,.26,CO],[-1.05,.72,.9,.7,0x9fd3ff],[0,.72,.9,.7,0xffe08a],[1.05,.72,.9,.7,0xb7ecc9]].map(([x,z,w,d,c])=>slab(w,d,.14,.08,M(c,.55),x,.14,z,web,.03));
const wall=M(WH,.85),win=new THREE.MeshStandardMaterial({color:0xffe9a8,emissive:0xffc95a,emissiveIntensity:.35,roughness:.3});
const parts=[];const part=(o,at,fx,fy,fz,rx=0,rz=0)=>{parts.push({o,at,p:o.position.clone(),f:new V3(fx,fy,fz),rx,rz});return o};
{const a=G(house),w=(ww,h,d,x,y,z)=>box(ww,h,d,wall,x,y,z,a,.04);
part(w(2.7,1.75,.14,0,1.03,-1.05),0,0,1,-5);part(w(.14,1.75,2.1,-1.28,1.03,0),.12,-5,1,0);part(w(.14,1.75,2.1,1.28,1.03,0),.24,5,1,0);
const f=G(a,0,1.03,1.05);box(2.7,1.75,.14,wall,0,0,0,f,.04);
const dr=G(f,0,0,.08);box(.72,1.25,.1,M(0x1f6f5c,.5),0,-.25,0,dr,.06);mesh(new THREE.SphereGeometry(.05,14,10),M(0xffd56b,.3,.6),.23,-.25,.08,dr);
for(const x of[-.86,.86]){const q=G(f,x,.08,.07);box(.66,.7,.1,M(0xffffff,.6),0,0,0,q,.04);box(.52,.56,.06,win,0,0,.04,q,.03);box(.04,.56,.05,M(0xffffff,.6),0,0,.07,q,.01);box(.52,.04,.05,M(0xffffff,.6),0,0,.07,q,.01);box(.76,.09,.2,M(0xffffff,.6),0,-.4,.05,q,.03)}
part(f,.36,0,1,5);
const tri=new THREE.Shape();tri.moveTo(-1.27,0);tri.lineTo(1.27,0);tri.lineTo(0,1.12);const tg=new THREE.ExtrudeGeometry(tri,{depth:2.0,bevelEnabled:false});tg.translate(0,0,-1);const gb=mesh(tg,wall,0,1.9,0,a);gb.rotation.y=0;part(gb,.55,0,5,0);
for(const k of[-1,1]){const q=G(a,k*.76,2.42,0);const b=box(1.98,.16,2.66,M(CO,.6),0,0,0,q,.06);b.rotation.z=-k*.724;for(let i=0;i<4;i++){const l=box(.05,.03,2.6,M(0xe2553a,.7),0,0,0,b,.01);l.position.set(-.72+i*.48,.09,0)}part(q,.74+(k>0?.14:0),k*4,4,0,0,k)}
const c=G(a,.72,2.75,-.5);box(.34,.85,.34,M(0xf0d9c0,.9),0,0,0,c,.03);box(.44,.12,.44,M(0xe2553a,.7),0,.45,0,c,.03);part(c,1.05,0,5,0)}
/* ---- Дүкен ---- */
const shop=G(top,0,.74,-.35);const sh=[];
{const w=M(0xfff6ea,.85),a=G(shop);slab(4.1,3,.16,.18,M(0xe9dcc6,.9),0,0,0,a,.04);slab(3.76,2.6,.04,.1,M(0xc98f5e,.75),0,.15,0,a,.01);
box(3.9,2.35,.14,w,0,1.33,-1.35,a,.04);for(const k of[-1,1])box(.14,2.35,2.8,w,k*1.88,1.33,0,a,.04);
box(3.9,.62,.16,w,0,2.2,1.35,a,.04);for(const x of[-1.83,-.52,.52,1.83])box(.18,1.8,.18,M(0xffffff,.6),x,1.05,1.35,a,.05);for(const k of[-1,1])box(1.3,.32,.16,M(0x1f6f5c,.6),k*1.17,.32,1.35,a,.04);
slab(4.2,3.1,.2,.16,M(0xfff6ea,.8),0,2.48,0,a,.05);
const gl=new THREE.MeshStandardMaterial({color:0xcff3ff,transparent:true,opacity:.13,roughness:.05,metalness:.2});for(const k of[-1,1]){const q=mesh(new THREE.PlaneGeometry(1.14,1.42),gl,k*1.17,1.18,1.37,a);q.castShadow=q.receiveShadow=false}
// іші: ілгіш, манекен, сөре
const rail=G(a,-1.17,0,.35);mesh(new THREE.CylinderGeometry(.025,.025,1.15,10),M(0x2a2d30,.3,.8),0,1.72,0,rail).rotation.z=Math.PI/2;
[['hoodie',0x2f6fb0],['tee',0xf4b942],['hoodie',0xe0527f]].forEach(([k,c],i)=>{const g=wear(k,c,.78);g.position.set(-.36+i*.36,1.24,.12+i*.07);g.rotation.y=.12;rail.add(g)});
const dm=G(a,1.17,0,.55);mesh(new THREE.CylinderGeometry(.24,.26,.07,24),M(0x2a2d30,.5),0,.52,0,dm);const dd=wear('dress',0xe4482a,1.15);dd.position.set(0,1.13,0);dm.add(dd);mesh(new THREE.SphereGeometry(.13,20,16),M(0xf6e7d8,.6),0,1.82,0,dm);
const sf=G(a,0,0,-1.1);for(let j=0;j<3;j++){box(2.9,.06,.35,M(0xb57a4a,.8),0,.65+j*.55,0,sf,.02);for(let i=0;i<7;i++)box(.3,.17,.27,M([0xffc24a,0x2f6fb0,0xe4482a,0x55b765,0xffffff][(i+j*2)%5],.85),-1.22+i*.4,.77+j*.55,0,sf,.05)}
const lamp=new THREE.PointLight(0xffd9a0,5,5,1.6);lamp.position.set(0,2.1,.4);a.add(lamp);
// күнқағар
const aw=G(a,0,2.02,1.42);for(let i=0;i<11;i++){const q=G(aw,-1.95+i*.39,0,0),m=M(i%2?0xffffff:0xe4482a,.75);const b=box(.39,.05,.95,m,0,-.17,.42,q,.012);b.rotation.x=.42;const c=mesh(new THREE.CylinderGeometry(.195,.195,.05,18,1,false,0,Math.PI),m,0,-.36,.86,q);c.rotation.set(Math.PI/2,Math.PI/2,0,'XYZ')}
const sg=G(a,0,2.98,1.2);box(3.1,.74,.16,M(0x173d33,.6),0,0,0,sg,.08);const l=label(2.9,.66,'КИІМ ДҮКЕНІ',{s:.52,em:.7,ls:2});l.position.z=.085;sg.add(l);for(const k of[-1.2,1.2])box(.08,.4,.08,M(0x2a2d30,.5),k,-.4,0,sg,.02);
for(let i=0;i<12;i++){const m=new THREE.MeshStandardMaterial({color:0xfff0c0,emissive:0xffd36b,emissiveIntensity:1.4});mesh(new THREE.SphereGeometry(.05,10,8),m,-1.5+i*.273,.44,.02,sg);sh.push(m)}
for(const k of[-1,1]){const q=G(a,k*1.75,.02,1.95);mesh(new THREE.CylinderGeometry(.2,.15,.32,18),M(0xf3a24a,.8),0,.2,0,q);mesh(new THREE.IcosahedronGeometry(.27,3),M(0x37a35a,.9),0,.52,0,q)}}
/* ---- Белгілер ---- */
const pin=G(s);{const m=M(0xff4d4d,.35);const pts=[];for(let i=0;i<=24;i++){const a=i/24*Math.PI*.72;pts.push(new THREE.Vector2(Math.sin(a)*.5,1.15+Math.cos(a)*.5))}pts.push(new THREE.Vector2(.02,0));mesh(new THREE.LatheGeometry(pts,40),m,0,0,0,pin);mesh(new THREE.SphereGeometry(.21,24,18),M(0xffffff,.4),0,1.17,.36,pin)}
const post=G(s);{box(.12,1.5,.12,M(0x8a5a3c,.9),0,.7,0,post,.03);box(2.5,.62,.14,M(0xffffff,.6),0,1.55,0,post,.09);const l=label(2.36,.5,'tapcloud / kiim',{c:'#15181a',s:.6,ls:-3});l.position.set(0,1.55,.08);post.add(l)}
const lock=G(s);const shk=G(lock,0,.62,0);{const g=M(0xffc02e,.28,.55),st=M(0xdfe5e8,.22,.85);box(1.15,.95,.42,g,0,.2,0,lock,.16);mesh(new THREE.TorusGeometry(.33,.085,16,32,Math.PI),st,0,.32,0,shk);for(const k of[-1,1])mesh(new THREE.CylinderGeometry(.085,.085,.42,16),st,k*.33,.12,0,shk);mesh(new THREE.CylinderGeometry(.12,.12,.06,20),M(INK,.5),0,.27,.21,lock).rotation.x=Math.PI/2;box(.09,.28,.06,M(INK,.5),0,.12,.21,lock,.02)}
const ghostOf=o=>{const g=o.clone();const m=new THREE.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:.6,roughness:.4});g.traverse(c=>{if(c.isMesh){c.material=m;c.castShadow=false}});s.add(g);return[g,m]};
const tile=G(s);slab(2.3,2.3,.4,.4,M(WH),0,0,0,tile,.08);const gT=ghostOf(tile),gP=ghostOf(pin),gL=ghostOf(lock);tile.visible=false;
const dome=new THREE.Mesh(new THREE.SphereGeometry(4.5,48,32,0,Math.PI*2,0,Math.PI/2),new THREE.MeshStandardMaterial({color:0x8affc4,emissive:0x3dff9f,emissiveIntensity:.5,transparent:true,opacity:0,side:2,depthWrite:false}));s.add(dome);
const ring=new THREE.Mesh(new THREE.TorusGeometry(1,.05,12,80),new THREE.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:0}));ring.rotation.x=Math.PI/2;s.add(ring);
/* ---- Claude роботы ---- */
const bot=G(s),prop=G(bot,0,.62,0);{const c=M(0xe07a52,.5);box(1.15,.92,.92,c,0,0,0,bot,.28);box(.86,.5,.1,M(0x2a1a14,.35),0,.06,.43,bot,.16);bot.eyes=[-.19,.19].map(x=>{const e=mesh(new THREE.CapsuleGeometry(.055,.1,6,12),new THREE.MeshStandardMaterial({color:0xfff3e0,emissive:0xffe2b8,emissiveIntensity:1}),x,.07,.49,bot);e.castShadow=false;return e});
bot.arms=[-1,1].map(k=>{const a=G(bot,k*.6,-.1,.05);mesh(new THREE.CapsuleGeometry(.09,.32,6,12),c,k*.1,-.2,.08,a).rotation.z=k*.35;return a});mesh(new THREE.CylinderGeometry(.04,.04,.24,10),M(0x2a2d30,.4,.6),0,.52,0,bot);for(let i=0;i<3;i++){const q=G(prop);q.rotation.y=i*2.094;box(.72,.025,.15,M(0xffffff,.5),.36,0,0,q,.01)}mesh(new THREE.SphereGeometry(.08,14,10),M(0xffffff,.4),0,.02,0,prop);const l=label(.9,.24,'Claude',{s:.82});l.position.set(0,-.29,.468);bot.add(l)}
/* ---- Адамдар ---- */
const SK=[0xf6cfae,0xe2b08c,0xc98f6a,0xf3c6a0],CL=[0x2f6fb0,0xffc24a,0xe0527f,0x7a5cd6,0xff7a4a,0x1fa3a3,0xffffff];
const ppl=Array.from({length:7},(_,i)=>{const g=G(top),b=G(g);mesh(new THREE.CapsuleGeometry(.17,.26,8,18),M(CL[i],.75),0,.36,0,b);mesh(new THREE.SphereGeometry(.165,22,18),M(SK[i%4],.7),0,.82,0,b);const h=mesh(new THREE.SphereGeometry(.178,22,14,0,6.3,0,1.45),M([0x2a1a14,0x5a3420,0x15181a,0xb5763a][i%4],.9),0,.845,-.015,b);h.rotation.x=-.25;for(const k of[-1,1]){const e=mesh(new THREE.SphereGeometry(.018,8,6),M(0x15181a,.4),k*.06,.82,.155,b);e.castShadow=false}g.b=b;return g});
const gate=G(top,1.9,.74,2.35);const gm=new THREE.MeshStandardMaterial({color:0x38e08f,emissive:0x1fe083,emissiveIntensity:.9,roughness:.3});mesh(new THREE.TorusGeometry(.62,.085,18,48),gm,0,.68,0,gate);const gi=new THREE.Mesh(new THREE.CircleGeometry(.58,40),new THREE.MeshBasicMaterial({color:0xd9ffec,transparent:true,opacity:.75}));gi.position.y=.68;gate.add(gi);gate.rotation.y=.45;
const cf=Array.from({length:90},(_,i)=>{const h=n=>{const v=Math.sin(i*127.1+n*311.7)*43758.5;return v-Math.floor(v)};const m=mesh(new THREE.BoxGeometry(.13,.02,.08),M([0xff6b4a,0xffc24a,0x2f6fb0,0xffffff,0xe0527f,0x1f9d63][i%6],.7),0,0,0,s);m.castShadow=false;m.d=[h(1)*6.28,1.5+h(2)*3.4,4+h(3)*4.5,h(4)*9,h(5)*9];return m});
/* ---- Телефон ---- */
const ph=G(cam);{box(2.06,4.2,.2,M(0x111315,.3,.5),0,0,0,ph,.09);const f=slab(2.06,4.2,.24,.3,M(0x1a1d20,.28,.6),0,0,0,ph,.05);f.rotation.x=Math.PI/2;f.position.z=-.13;ph.children[0].visible=false}
const SW=720,SH=1500,scr=canvasTex(SW,SH);const sm=new THREE.Mesh(new THREE.PlaneGeometry(1.9,3.96),new THREE.MeshBasicMaterial({map:scr,toneMapped:false}));{const uv=0;}sm.position.z=.118;ph.add(sm);
const img=new Image();const X=scr.ctx,rr=(x,y,w,h,q,c)=>{X.beginPath();X.roundRect(x,y,w,h,q);X.fillStyle=c;X.fill()};
const font=(w,z,ls=-1)=>{X.font=`${w} ${z}px Onest`;X.letterSpacing=ls+'px'};
const MSG=['Маған киім','дүкенін жасап бер'];
const clip=()=>{X.clearRect(0,0,SW,SH);X.save();X.beginPath();X.roundRect(0,0,SW,SH,96);X.clip()};
const chat=(typed,sent,reply)=>{clip();X.fillStyle='#faf8f4';X.fillRect(0,0,SW,SH);X.fillStyle='#15181a';font(650,46);X.textAlign='center';X.fillText('Claude',SW/2,112);X.fillStyle='#e6e1d8';X.fillRect(0,154,SW,3);X.textAlign='left';
 const full=MSG.join('\n'),tx=full.slice(0,Math.ceil(typed*full.length)).split('\n');
 if(sent>0){X.globalAlpha=cl(sent*3);const y=lerp(1000,250,out(sent));rr(96,y,564,200,56,'#15181a');X.fillStyle='#fff';font(550,56,-2);MSG.forEach((l,i)=>X.fillText(l,142,y+88+i*70));X.globalAlpha=1}
 if(reply>0){X.globalAlpha=cl(reply*3);rr(60,500,64,64,20,'#e07a52');X.fillStyle='#15181a';font(550,50,-1.5);X.fillText('Жасап жатырмын…',150,549);X.globalAlpha=1}
 rr(40,1150,640,270,64,'#fff');X.lineWidth=4;X.strokeStyle='#d8d2c6';X.stroke();if(!sent){font(500,54,-2);X.fillStyle='#15181a';if(typed>0)tx.forEach((l,i)=>X.fillText(l,86,1232+i*68));else{X.fillStyle='#a59f93';X.fillText('Не жасайық?',86,1232)}}
 const on=typed>=1&&!sent;rr(576,1322,80,80,40,on||sent?'#e07a52':'#d8d2c6');X.strokeStyle='#fff';X.lineWidth=8;X.lineCap='round';X.beginPath();X.moveTo(616,1382);X.lineTo(616,1344);X.moveTo(600,1358);X.lineTo(616,1342);X.lineTo(632,1358);X.stroke();X.restore();scr.needsUpdate=true};
const site=(sc,tap,add)=>{clip();X.fillStyle='#fff';X.fillRect(0,0,SW,SH);if(img.width)X.drawImage(img,0,sc,SW,SH,0,0,SW,SH);
 rr(0,1326,SW,180,0,'#fff');X.fillStyle='#eee7dc';X.fillRect(0,1326,SW,3);const q=1-Math.sin(tap*Math.PI)*.05;X.save();X.translate(SW/2,1408);X.scale(q,q);rr(-320,-52,640,104,30,add?'#1f9d63':'#15181a');X.fillStyle='#fff';X.textAlign='center';font(600,46,-1.5);X.fillText(add?'Себетке салынды ✓':'Себетке салу',0,17);X.restore();X.textAlign='left';
 if(tap>0&&tap<1){X.beginPath();X.arc(SW/2,1408,30+tap*130,0,7);X.strokeStyle=`rgba(31,157,99,${1-tap})`;X.lineWidth=12;X.stroke()}X.restore();scr.needsUpdate=true};
/* ---- Камера ---- */
const K=[[0,.05,.1,21,0,2.2,0],[2.1,.12,.2,20,0,2.2,0],[2.9,.5,.32,24,0,2.7,0],[4.5,.62,.3,23,0,2.8,0],[5.6,.72,.1,28,0,1.9,0],[6.6,.72,.1,31,0,1.7,0],[9.5,.76,.16,31,0,1.7,0],[10.9,.785,.56,38,0,.9,0],[11.9,.785,.54,37,0,.9,0],[12.6,.62,.2,27,.2,1.05,.4],[13.5,.58,.2,26.5,.2,1.05,.4],[14.3,.42,.32,30,-.1,1.5,.6],[15.9,.32,.32,29,-.1,1.5,.6],[16.7,.1,.28,24,0,1.9,0],[18.0,.2,.34,27,0,1.9,0],[19.4,.34,.42,33,0,1.6,0],[23.2,.4,.44,32,0,1.6,0],[23.75,.3,.27,26,0,2.0,0],[24.75,.12,.17,19.5,0,2.1,0],[25.5,.42,.3,25,.4,1.2,.6],[27.2,.32,.3,27,.6,.6,.9],[28.9,.55,.4,34,0,.8,0],[30.2,.74,.5,40,0,1.0,0],[33.5,.85,.52,41,0,1.0,0],[36,.95,.52,41,0,1.0,0]];
const camAt=t=>{let i=0;while(i<K.length-2&&t>K[i+1][0])i++;const a=K[i],b=K[i+1],p=cl((t-a[0])/(b[0]-a[0])),e=p*p*(3-2*p);const v=a.map((x,j)=>lerp(x,b[j],e));const[,az,ev,d,x,y,z]=v;cam.position.set(x+Math.sin(az)*Math.cos(ev)*d,y+Math.sin(ev)*d,z+Math.cos(az)*Math.cos(ev)*d);cam.lookAt(x,y,z);cam.updateMatrixWorld()};
const bz=(a,b,c,p)=>a.clone().multiplyScalar((1-p)**2).add(b.clone().multiplyScalar(2*p*(1-p))).add(c.clone().multiplyScalar(p*p));
window.seek=t=>{
 camAt(t);
 const LAND=10.85,FLY=1.35;              // үй жерге қонатын сәт
 const hy=t<LAND?FLY+Math.sin(t*2.2)*.07-(t>4.7?Math.sin(P(t,4.75,1.1)*Math.PI)*.75:0)+Math.sin(P(t,9.8,1.05)*Math.PI)*.7+lerp(0,.74-FLY,io(P(t,10.45,.4))):.74;
 const wob=t<LAND?Math.sin(t*9)*.05*P(t,4.7,.3)*(1-P(t,9.6,.6)):0;
 const sq=1-Math.sin(P(t,LAND,.35)*Math.PI)*.12;
 // браузер
 const lay=io(P(t,1.75,.75)),ent=back(P(t,.05,.6),1.3);web.visible=t<24;web.position.set(0,lerp(2.6,hy,lay),lerp(0,0,lay));web.rotation.set(lerp(Math.PI/2-.12,0,lay)+(1-lay)*0,(1-lay)*Math.sin(t*1.5)*.2,wob);web.scale.setScalar(Math.max(.001,ent*lerp(1.25,1,lay)));
 bl.forEach((b,i)=>{const p=back(P(t,.35+i*.09,.4)),q=io(P(t,2.35+i*.05,.35));b.scale.set(Math.max(.001,p*(1-q*.999)),Math.max(.001,p*(1+3*Math.sin(P(t,1.2+i*.05,.5)*Math.PI))),Math.max(.001,p*(1-q*.999)))});
 // үй
 const gone=P(t,23.45,.22),hs=1-io(gone);house.visible=t>2.4&&gone<1;house.position.set(0,hy+.12,0);house.rotation.set(0,gone*2.5,wob);house.scale.set(Math.max(.001,hs)*(2-sq),Math.max(.001,hs)*sq,Math.max(.001,hs)*(2-sq));if(gone>0)web.scale.setScalar(Math.max(.001,1-io(gone)));
 parts.forEach(({o,at,p,f,rz})=>{const a=2.65+at*1.12,q=P(t,a,.42),e=1-back(q,1.2);o.visible=q>0;o.position.set(p.x+f.x*e,p.y+f.y*e*.8,p.z+f.z*e);o.rotation.z=rz*e*.8;const z=Math.min(1,.4+q);o.scale.setScalar(z)});
 win.emissiveIntensity=.35+.9*P(t,11.0,.3);
 // жер
 const up=P(t,9.75,1.1),ly=lerp(-13,0,back(up,.7));land.visible=t>9.7;const hitd=Math.sin(P(t,LAND,.45)*Math.PI)*-.28+(t>24?Math.sin(P(t,23.6,.4)*Math.PI)*-.2:0);const bob=t>LAND?Math.sin((t-LAND)*1.3)*.0:0;land.position.y=ly+hitd+bob;land.rotation.y=(1-out(up))*1.8;if(t>=LAND){house.position.y+=hitd;web.position.y+=hitd}
 const spl=io(P(t,12.05,.5))*(1-io(P(t,13.3,.5)));low.position.y=-1.15-.55*spl;
 const boost=P(t,12.0,.3)*(1-P(t,13.5,.4))+P(t,32.2,.3);leds.forEach(([m,k])=>m.emissiveIntensity=(Math.sin(t*(3+k%5)+k*1.7)>-.1?1:.08)*(1+1.6*boost));brand.forEach(l=>l.material.emissiveIntensity=.75+boost*.6);
 floor.position.y=-1.75;floor.visible=t>9.7;floor.material.opacity=.34*up;blob.visible=t>2&&t<10.6;blob.material.opacity=P(t,2,.5)*(1-P(t,9.9,.6));blob.scale.setScalar(1-(hy-1.35)*.35);
 trees.forEach((g,i)=>show(g,back(P(t,11.15+i*.13,.5))*g.k));pathG.children.forEach((c,i)=>{const p=back(P(t,11.25+i*.08,.35));c.visible=p>.001;c.scale.setScalar(Math.max(.001,p))});
 // елестер: жер, мекенжай, құлып
 const gx=1-io(P(t,9.5,.35));[[gT,6.75,0,-1.15,0,1],[gP,7.75,-2.35,1.7,1.2,1.25],[gL,8.95,2.15,1.9,-.6,1.15]].forEach(([[g,m],a,x,y,z,k],i)=>{const p=back(P(t,a,.4))*gx;show(g,p*k);g.position.set(x,y+Math.sin(t*2.4+i*2)*.1,z);g.rotation.y=.7+(i==0?.1:0)+(1-gx)*3;m.opacity=.72});
 // мекенжай
 const a1=P(t,13.7,.45),pinx=2.15,pinz=1.9,pv=t>13.6;pin.visible=pv&&t<24;pin.position.set(pinx,.76+(1-out(a1))*6+Math.abs(Math.sin(P(t,14.15,.5)*Math.PI))*.35,pinz);pin.scale.setScalar(Math.max(.001,1.05*(1-P(t,23.4,.25))));pin.rotation.y=t*1.5;pin.scale.y*=1-Math.sin(P(t,14.12,.25)*Math.PI)*.25;
 const b1=back(P(t,14.6,.5));post.position.set(-1.6,.74,2.35);post.rotation.y=.35;show(post,b1*.92*(1-P(t,23.4,.25)));
 // құлып
 const c1=P(t,16.15,.5),cv=t>16.1&&t<18.6;lock.visible=cv;const lk=1.25*(1-io(P(t,18.2,.35)));lock.position.set(0,1.7+(1-back(c1,1.2))*5.5,2.25);lock.rotation.y=(1-out(c1))*3+Math.sin(t*2)*.08;lock.scale.setScalar(Math.max(.001,lk));shk.position.y=.62+.3*(1-back(P(t,16.85,.22)));
 const dp=P(t,16.95,.75);dome.position.y=.6;dome.scale.setScalar(Math.max(.01,out(dp)));dome.visible=dp>0&&t<18.7;dome.material.opacity=.2*(1-P(t,17.7,.9))*(dp>0?1:0)+.0;
 // соққы толқыны
 const rp=[[LAND,.76],[14.12,.78],[23.62,.78]].find(([a])=>t>=a&&t<a+.7);ring.visible=!!rp;if(rp){const p=P(t,rp[0],.7);ring.position.set(rp[0]==14.12?pinx:0,rp[1],rp[0]==14.12?pinz:0);const k=(rp[0]==14.12?1.6:4.8)*out(p)+.3;ring.scale.set(k,k,1);ring.material.opacity=.85*(1-p)}
 // робот
 const bv=(t>2.2&&t<11.9)||(t>23.0&&t<26.2)||t>30.7;bot.visible=bv;if(bv){let p;
  if(t<11.9){const e=out(P(t,2.2,.55)),x=P(t,9.72,.75);const ang=t<4.4?t*2.1:0;p=new V3(2.7+Math.sin(ang)*.5+(1-e)*5,3.9+Math.cos(ang*1.3)*.45+(1-e)*3,1.3);if(t>4.7)p.lerp(new V3(0,hy+4.35,0),io(P(t,4.7,.4))*(1-io(P(t,10.2,.5))));p.x+=io(x)*13;p.y+=io(x)*2}
  else if(t<26.2){const e=out(P(t,23.0,.45)),x=io(P(t,24.0,.6));p=new V3(-1.9-(1-e)*5-x*5,5.3+(1-e)*2+x*4,1.5)}
  else{const e=back(P(t,30.7,.6),1);const z=io(P(t,33.3,.5));p=new V3(1.9+z*7,6.6+(1-e)*5,-1.9-z*7)}
  p.y+=Math.sin(t*5)*.06;bot.position.copy(p);bot.lookAt(cam.position.x,p.y,cam.position.z);bot.rotation.z=wob*2+Math.sin(t*2.5)*.06;prop.rotation.y=t*31;const bk=(t%2.3)<.1?.15:1;bot.eyes.forEach(e=>e.scale.y=bk);const str=t>4.7&&t<10.4?1:0;bot.arms.forEach((a,i)=>a.rotation.x=str?Math.sin(t*30+i)*.15:-.6+Math.sin(t*11+i*3)*.55);bot.scale.setScalar(t>30?1.5:1.05)}
 // дүкен
 const sp=P(t,23.6,.62),se=sp<=0?0:1-Math.pow(2,-8*sp)*Math.cos(sp*13);shop.visible=sp>0;shop.scale.set(Math.max(.001,se),Math.max(.001,se*(1+Math.sin(sp*Math.PI)*.12)),Math.max(.001,se));shop.rotation.y=(1-out(sp))*-1.2;sh.forEach((m,i)=>m.emissiveIntensity=((Math.floor(t*5)+i)%3?.7:2.2));
 cf.forEach(c=>{const k=t-23.62,[a,v,u,rx,ry]=c.d;c.visible=k>0&&k<2.4;if(c.visible){c.position.set(Math.cos(a)*v*k*.95,2.2+u*k*1.25-4.4*k*k,Math.sin(a)*v*k*.95);c.rotation.set(rx*k*2,ry*k*2,0);c.scale.setScalar(1.35*(1-P(k,1.9,.5)))}});
 // адамдар: сілтеме сақинасынан шығып, дүкенге кіреді
 show(gate,back(P(t,24.2,.45)));gi.material.opacity=.6+.2*Math.sin(t*6);const A=new V3(1.95,0,2.3),C=new V3(.55,0,2.55),D=new V3(0,.12,.75);
 ppl.forEach((g,i)=>{const a=24.55+i*.62,cyc=5.2;let u=(t-a);if(u<0){g.visible=false;return}u=u%cyc;const p=u/2.5;g.visible=p<1;if(p>=1)return;const q=bz(A,C,D,p),n=bz(A,C,D,Math.min(1,p+.02));const hop=Math.abs(Math.sin(u*8.5));g.position.set(q.x,.76+q.y*p+hop*.13,q.z);g.rotation.y=Math.atan2(n.x-q.x,n.z-q.z);g.b.rotation.z=Math.sin(u*8.5)*.1;g.b.scale.set(1+(1-hop)*.05,1-(1-hop)*.08,1);g.scale.setScalar(1.12*Math.min(1,p*9)*(1-P(p,.93,.07)))});
 // телефон
 const inn=back(P(t,18.55,.65),.9),ou=io(P(t,23.35,.4)),i2=back(P(t,25.05,.6),.8),o2=io(P(t,28.55,.5)),i3=back(P(t,30.05,.5),1);ph.visible=false;
 if(t>18.5&&t<23.8){ph.visible=true;ph.position.set(.02,-.12-(1-inn)*4.6-ou*4.6,-9.4);ph.rotation.set(-.06,-.24+Math.sin(t*1.1)*.05,.03);ph.scale.setScalar(.68);chat(P(t,21.5,1.35),P(t,23.05,.3),P(t,23.25,.2))}
 else if(t>25&&t<29.2){ph.visible=true;const g=io(P(t,26.95,.55));ph.position.set(lerp(.62,.0,g)+(1-i2)*3.2+o2*3.6,lerp(-.95,.02,g),lerp(-12.2,-9.4,g));ph.rotation.set(-.04,lerp(-.42,-.1,g)+Math.sin(t*1.3)*.04,lerp(-.05,0,g));ph.scale.setScalar(.68);site(1180*io(P(t,25.9,1.5))*1,P(t,27.75,.4),t>27.9)}
 else if(t>30){ph.visible=true;const k=i3;ph.position.set(-.86-io(P(t,33.3,.5))*2.6,.98-(1-k)*4,-11);ph.rotation.set(-.05,.42+Math.sin(t*1.2)*.04,.06);ph.scale.setScalar(.36);chat(1,1,1)}
 r.render(s,cam)};
document.fonts.ready.then(async()=>{await Promise.all(['500','600','700'].map(w=>document.fonts.load(w+' 40px Onest','Кқs')));img.src='site.png';await img.decode();window.ok=1});
