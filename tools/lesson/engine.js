const cl01=x=>Math.max(0,Math.min(1,x)),ease=x=>{x=cl01(x);return 1-Math.pow(1-x,4)},io=x=>{x=cl01(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2};
const T=window.KT||(x=>x);window.DUR=T(392.4);
SC.forEach(s=>{s.s=T(s.s);if(s.map)s.map=s.map.map(([a,...r])=>[T(a),...r]);if(s.cur){const e=s.cur.end;s.cur=s.cur.map(([a,...r])=>[T(a),...r]);if(e)s.cur.end=T(e)}});CH.forEach(c=>c[0]=T(c[0]));
const stage=document.getElementById("stage");
SC.forEach((s,i)=>{const d=document.createElement("section");d.className="sc"+(s.dk?" dk":"");d.innerHTML=s.html;d.style.zIndex=1;stage.append(d);s.el=d;
 s.a=[...d.querySelectorAll("[i],[o]")].map(e=>({e,i:T(+(e.getAttribute("i")??-9)),o:T(+(e.getAttribute("o")??1e9)),d:+(e.getAttribute("d")??.6),fx:e.getAttribute("fx")||"up",txt:e.getAttribute("fx")==="type"?e.textContent:null}));
 s.v=[...d.querySelectorAll("[v]")].map(e=>({e,l:e.getAttribute("v").split(";").map(p=>{const [n,r]=p.split("=");return[n,r.split(",").map(k=>{const [x,t="-9",du=".8"]=k.split(/[@~]/);return[+x,T(+t),+du]})]})}));
 s.c=[...d.querySelectorAll("[on]")].map(e=>({e,l:e.getAttribute("on").split(",").map(r=>r.split("-").map(x=>T(+x)))}));
 s.y=[...d.querySelectorAll("[type-at]")].map(e=>{const [a,b]=e.getAttribute("type-at").split("-").map(Number);const x=e.textContent;e.textContent="";return{e,a,b,x}})});
const ch=document.getElementById("ch");CH.forEach(([,n])=>{const d=document.createElement("div");d.innerHTML=`<s></s>${n}`;ch.append(d)});
const val=(ks,t)=>{let x=ks[0][0];for(const [n,a,d] of ks.slice(1))x+=(n-x)*io((t-a)/d);return x};
const cur=document.getElementById("cur"),rip=document.getElementById("rip");
let sig="",frame;
const setS=(e,k,v)=>{if(e.style.getPropertyValue(k)!==v){e.style.setProperty(k,v);dirty=true}};let dirty=true;
window.render=t=>{dirty=false;
 let dark=false,C=null;
 SC.forEach((s,n)=>{const nx=SC[n+1],vis=t>=s.s&&(!nx||t<nx.s+.4);setS(s.el,"visibility",vis?"visible":"hidden");if(!vis)return;
  setS(s.el,"z-index",String(n+1));const p=n?ease((t-s.s)/.4):1;setS(s.el,"opacity",p.toFixed(3));if(p>.5)dark=!!s.dk;
  setS(s.el,"--T",s.spin?(t%60).toFixed(3):"0");
  for(const {e,i,o,d,fx} of s.a){const q=ease((t-i)/d),z=1-ease((t-o)/.35);let op=(fx==="wipe"||fx==="grow"?(t>=i?1:0):cl01((t-i)/(d*.6)))*z,tr="none",cp="none";
   if(fx==="up")tr=`translateY(${((1-q)*38).toFixed(2)}px)`;if(fx==="left")tr=`translateX(${((q-1)*70).toFixed(2)}px)`;if(fx==="right")tr=`translateX(${((1-q)*70).toFixed(2)}px)`;if(fx==="pop")tr=`scale(${(.72+.28*q).toFixed(4)})`;if(fx==="grow")tr=`scaleX(${q.toFixed(4)})`;if(fx==="wipe")cp=`inset(-10% ${((1-io((t-i)/d))*100).toFixed(2)}% -10% -2%)`;
   setS(e,"opacity",op.toFixed(3));setS(e,"transform",tr==="none"||q>=1?(e.dataset.t||"none"):tr);if(fx==="wipe")setS(e,"clip-path",q>=1?"none":cp)}
  for(const {e,l} of s.v)for(const [n2,ks] of l)setS(e,"--"+n2,val(ks,t).toFixed(3));
  for(const {e,l} of s.c){const on=l.some(([a,b=1e9])=>t>=a&&t<b);if(e.classList.contains("on")!==on){e.classList.toggle("on",on);dirty=true}}
  for(const {e,a,b,x} of s.y){const k=Math.round(cl01((t-a)/(b-a))*x.length);if(e.dataset.k!==String(k)){e.dataset.k=k;e.textContent=x.slice(0,k);dirty=true}}
  if(s.map){frame??=s.el.querySelector("iframe");const W=frame.contentWindow;let m=s.map[0][1];for(let k=0;k<s.map.length-1;k++){const [a,x]=s.map[k],[b,y]=s.map[k+1];if(t>=a&&t<b)m=y<x-.01||s.map[k][2]?x:x+(y-x)*(t-a)/(b-a);if(t>=b)m=y}W.render(m);dirty=true}
  if(s.cur&&t<(nx?nx.s:1e9))C=s.cur;
 });
 let op=0;setS(rip,"opacity","0");
 if(C){let [t0,x,y]=C[0];for(const [tt,nx,ny] of C.slice(1)){const q=io((t-tt+.9)/.85);x+=(nx-x)*q;y+=(ny-y)*q}op=cl01((t-t0)/.3)*(C.end?1-cl01((t-C.end)/.3):1);setS(cur,"transform",`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`);for(const [tt,nx,ny,ck] of C)if(ck&&t>=tt&&t<tt+.45){const d=(t-tt)/.45;setS(rip,"opacity",(1-d).toFixed(2));setS(rip,"transform",`translate(${nx+10}px,${ny+8}px) scale(${(.3+d).toFixed(2)})`)}}
 setS(cur,"opacity",op.toFixed(2));
 ch.className=dark?"dk":"";setS(ch,"visibility",SC.some((s,n)=>s.map&&t>=s.s&&t<SC[n+1].s)?"hidden":"visible");CH.forEach(([a],k)=>{const b=CH[k+1]?.[0]??DUR,d=ch.children[k];d.classList.toggle("on",t>=a&&t<b);setS(d.firstChild,"--p",(Math.round(cl01((t-a)/(b-a))*230)/230).toFixed(4))});
 return dirty};
