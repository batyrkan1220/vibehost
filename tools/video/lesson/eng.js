const $=i=>document.getElementById(i),c01=x=>Math.max(0,Math.min(1,x)),ez=x=>1-(1-c01(x))**3,DUR=D.dur+.6;window.DUR=DUR;
const SS=S.filter(x=>x.t<9e4).sort((x,y)=>x.t-y.t);SS.forEach((x,i)=>{x.e=SS[i+1]?.t??1e6;const n=x.n=document.createElement("div");n.className="sc";n.innerHTML=x.html;$("st").append(n);
 x.q=[...n.querySelectorAll("*")].filter(e=>[...e.attributes].some(v=>v.name.startsWith("data-"))).map(e=>{const g=k=>e.dataset[k],nm=k=>g(k)?.split(",").map(Number);return{e,a:g("a")&&+g("a"),z:g("z")&&+g("z"),r:nm("r"),tap:g("tap")&&+g("tap"),ty:nm("ty"),c:g("c")&&JSON.parse(g("c")),sy:g("sy")&&JSON.parse(g("sy")),w:nm("w"),mv:nm("mv"),txt:e.textContent,cn:e.getAttribute("class")??""}});const E=Math.min(x.e,DUR);for(const v of x.q){if(v.tap)v.tap=Math.min(v.tap,E-.75);if(v.a)v.a=Math.min(v.a,E-.9);if(v.c)v.c.forEach(y=>y[0]=Math.min(y[0],E-(y[1]=="on"?.5:2)))}x.taps=x.q.filter(v=>v.tap&&v.tap<9e4).sort((p,q)=>p.tap-q.tap)});
const PS=Object.fromEntries(Object.keys(TT).map(p=>[p,SS.find(x=>x.p==p)?.t??1e6]));
$("bars").innerHTML="<i><u></u></i>".repeat(10);
window.taps=SS.flatMap(x=>x.taps.map(v=>v.tap));window.types=SS.flatMap(x=>x.q.filter(v=>v.ty).map(v=>v.ty));window.cuts=SS.map(x=>x.t);window.pops=SS.flatMap(x=>x.q.filter(v=>v.c).flatMap(v=>v.c.map(y=>y[0])));
let sig;const set=(e,k,v)=>{sig+=v+"|";if(e.style[k]!==v)e.style[k]=v};
window.render=t=>{sig="";const i=Math.max(0,SS.findLastIndex(x=>t>=x.t));
 SS.forEach((x,j)=>{const on=j==i||(j==i-1&&t<SS[i].t+.25);if(x.n.style.visibility!==(on?"visible":"hidden"))x.n.style.visibility=on?"visible":"hidden"});sig+=i+";";
 const cur=SS[i],f=i?c01((t-cur.t)/.25):1;set(cur.n,"opacity",f.toFixed(2));if(i&&f<1){set(SS[i-1].n,"opacity",(1-f).toFixed(2))}
 for(const x of i&&f<1?[SS[i-1],cur]:[cur])for(const v of x.q){const e=v.e;let o=1,ty=0,s=1;
  if(v.a!=null&&v.a!==""){const k=ez((t-v.a)/.35);o=k;ty=(1-k)*18}if(v.z)o*=1-c01((t-v.z)/.25);
  if(v.tap){const k=t-v.tap;if(k>0&&k<.3)s=1-.05*Math.sin(k/.3*Math.PI)}
  if(v.sy){let y=v.sy[0][1];for(const [at,to] of v.sy.slice(1)){y+=(to-y)*ez((t-at)/.7)}ty+=y}
  if(v.c){let c=v.cn,p=1;for(const [at,k] of v.c)if(t>=at){c+=" "+k;p=ez((t-at)/.5)}if(e.getAttribute("class")!==c)e.setAttribute("class",c);sig+=c;set(e,"filter",p<1?`brightness(${(1.35-.35*p).toFixed(2)})`:"none")}
  if(v.mv){const u=-60+60*ez((t-v.mv[0])/.6)*0,w=ez((t-v.mv[1])/.5);set(e,"transform",`translateX(${(w*166-6).toFixed(1)}px)`);continue}
  if(v.a!=null||v.z)set(e,"opacity",o.toFixed(2));if(v.a!=null||v.sy||v.tap)set(e,"transform",ty||s!=1?`translateY(${ty.toFixed(1)}px) scale(${s.toFixed(3)})`:"none");
  if(v.r){const k=t>=v.r[0]&&t<v.r[1],w=k?4+5*(1-c01((t-v.r[0])/.5)):0;set(e,"boxShadow",k?`0 0 0 ${w.toFixed(1)}px #ff6a3d`:"none")}
  if(v.w)set(e,"width",(100*c01((t-v.w[0])/(v.w[1]-v.w[0]))).toFixed(0)+"%");
  if(v.ty){const n=Math.round(v.txt.length*c01((t-v.ty[0])/(v.ty[1]-v.ty[0]))),y=v.txt.slice(0,n);if(e.textContent!==y)e.textContent=y;sig+=n}}
 // саусақ
 const v=cur.taps.find(v=>t<v.tap+.55);let o=0;if(v&&t>v.tap-.9){const R=v.e.getBoundingClientRect(),tx=R.left+R.width*(R.width>150?.72:.5),yy=R.top+R.height*.6,k=ez((t-v.tap+.9)/.75);o=c01((t-v.tap+.9)/.2)*(1-c01((t-v.tap-.3)/.25));set($("dot"),"left",(tx+(1-k)*90).toFixed(1)+"px");set($("dot"),"top",(yy+(1-k)*140).toFixed(1)+"px");const p=t-v.tap;set($("dot"),"transform",`scale(${(p>-.12&&p<.15?.8:1)})`);set($("rip"),"left",tx.toFixed(1)+"px");set($("rip"),"top",yy.toFixed(1)+"px");const q=c01(p/.5);set($("rip"),"opacity",p>0?(1-q).toFixed(2):"0");set($("rip"),"transform",`scale(${(1+q*1.6).toFixed(2)})`)}else set($("rip"),"opacity","0");set($("dot"),"opacity",o.toFixed(2));
 const p=cur.p;if($("ttl").dataset.p!=p){$("ttl").dataset.p=p;$("ttl").innerHTML=`<b>${p}</b><span>${TT[p]}</span>`}
 [...$("bars").children].forEach((b,j)=>{const s0=j?PS[j+1]:0,s1=PS[j+2]??DUR,e1=s1>9e4?DUR:s1;set(b.firstChild,"width",(Math.round(c01((t-s0)/(e1-s0))*40)*2.5).toFixed(1)+"%")});
 const h=D.caps.findLast(x=>t>=x[0]-.05)?.[1]??"";if($("sub").textContent!==h)$("sub").textContent=h;sig+=h;return sig};
