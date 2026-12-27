import * as THREE from 'three';
import {SVGLoader} from 'three/examples/jsm/loaders/SVGLoader.js';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
export {THREE};
export const cl=x=>Math.max(0,Math.min(1,x)),P=(t,a,d)=>cl((t-a)/d),out=p=>1-(1-p)**4,io=p=>p<.5?4*p**3:1-(2-2*p)**3/2,back=(p,s=1.9)=>1+(s+1)*(p-1)**3+s*(p-1)**2,lerp=(a,b,p)=>a+(b-a)*p;
export const el=p=>p<=0?0:p>=1?1:1+Math.pow(2,-9*p)*Math.sin((p*8-.75)*2.0944)*-1*(p<1?1:0);
export const M=(c,r=.55,m=0,o={})=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m,envMapIntensity:.36,...o});
export const mesh=(g,m,x=0,y=0,z=0,p)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;p&&p.add(o);return o};
export const box=(w,h,d,m,x,y,z,p,r=.05)=>mesh(new RoundedBoxGeometry(w,h,d,4,Math.min(r,w/2.01,h/2.01,d/2.01)),m,x,y,z,p);
export const G=(p,x=0,y=0,z=0)=>{const g=new THREE.Group();g.position.set(x,y,z);p&&p.add(g);return g};
// дөңгеленген тақта: үсті xz жазықтығында
export const slab=(w,d,h,r,m,x,y,z,p,b=.06)=>{const s=new THREE.Shape(),a=w/2-b,c=d/2-b;r-=b;s.moveTo(-a+r,-c);s.lineTo(a-r,-c);s.absarc(a-r,-c+r,r,-Math.PI/2,0);s.lineTo(a,c-r);s.absarc(a-r,c-r,r,0,Math.PI/2);s.lineTo(-a+r,c);s.absarc(-a+r,c-r,r,Math.PI/2,Math.PI);s.lineTo(-a,-c+r);s.absarc(-a+r,-c+r,r,Math.PI,Math.PI*1.5);const g=new THREE.ExtrudeGeometry(s,{depth:h-2*b,bevelEnabled:true,bevelSize:b,bevelThickness:b,bevelSegments:4,curveSegments:14});g.rotateX(-Math.PI/2);g.translate(0,b,0);return mesh(g,m,x,y,z,p)};
export const canvasTex=(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');f&&f(x,w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;t.ctx=x;return t};
export const label=(w,h,txt,o={})=>{const k=220,t=canvasTex(w*k,h*k,(x,W,H)=>{if(o.bg){x.fillStyle=o.bg;x.fillRect(0,0,W,H)}x.fillStyle=o.c||'#fff';x.textAlign='center';x.textBaseline='middle';x.letterSpacing=(o.ls||-2)+'px';x.font=`${o.w||700} ${H*(o.s||.6)}px Onest`;x.fillText(txt,W/2,H*(o.dy||.53))});return new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshStandardMaterial({map:t,transparent:!o.bg,roughness:.6,emissive:o.em?0xffffff:0,emissiveMap:o.em?t:null,emissiveIntensity:o.em||0}))};
export const WEAR={
 tee:['M22 8C26 13 38 13 42 8L49 11 60 24 51 32 47 28V57H17V28L13 32 4 24 15 11z','M22 8C25 17 39 17 42 8'],
 hoodie:['M23 13C22 2 42 2 41 13L51 18 59 50 50 53 46 36V58H18V36L14 53 5 50 13 18z','M23 13C26 22 38 22 41 13','M23 42H41L45 53H19z'],
 pants:['M18 6H46L52 58H37L32 28 27 58H12z','M18 12H46','M32 12V27'],
 dress:['M23 6C26 12 38 12 41 6L45 8 44 24C46 32 53 46 56 57 42 61 22 61 8 57 11 46 18 32 20 24L19 8z','M20 25C28 28 36 28 44 25'],
 coat:['M24 6L32 12 40 6 50 11 58 48 49 51 46 32 48 60H16L18 32 15 51 6 48 14 11z','M32 12V59','M24 6L30 24','M40 6L34 24']};
const L=new SVGLoader();
export const wear=(k,c,s=1,seam=.7)=>{const g=new THREE.Group(),W=WEAR[k];const sh=L.parse(`<svg><path d="${W[0]}"/></svg>`).paths[0].toShapes(true);const ge=new THREE.ExtrudeGeometry(sh,{depth:1.6,bevelEnabled:true,bevelSize:4.2,bevelOffset:-2.8,bevelThickness:3.6,bevelSegments:12,curveSegments:14});ge.translate(-32,-32,-.8);ge.scale(1,-1,1);const m=M(c,.82,0,{side:2});mesh(ge,m,0,0,0,g);
 const sc=new THREE.Color(c).multiplyScalar(seam);W.slice(1).forEach(d=>{L.parse(`<svg><path d="${d}"/></svg>`).paths[0].subPaths.forEach(sp=>{const pts=sp.getPoints(10).map(p=>new THREE.Vector3(p.x-32,32-p.y,4.3));if(pts.length<2)return;const cu=new THREE.CatmullRomCurve3(pts,false,'catmullrom',.02);mesh(new THREE.TubeGeometry(cu,24,.5,6),M(sc,.8),0,0,0,g)})});g.children[0].geometry.computeVertexNormals();const q=s/64;g.scale.set(q,q,q);return g};
export const setup=(w,h)=>{const r=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,alpha:false});r.setPixelRatio(1);r.setSize(w,h);r.shadowMap.enabled=true;r.shadowMap.type=THREE.VSMShadowMap;r.toneMapping=THREE.NeutralToneMapping;r.toneMappingExposure=.92;document.body.appendChild(r.domElement);const s=new THREE.Scene();const pm=new THREE.PMREMGenerator(r);s.environment=pm.fromScene(new RoomEnvironment(),.04).texture;return{r,s}};
export const sun=(s,x,y,z,i=2.6,e=8,sz=2048)=>{const l=new THREE.DirectionalLight(0xfff1dc,i);l.position.set(x,y,z);l.castShadow=true;l.shadow.mapSize.set(sz,sz);Object.assign(l.shadow.camera,{left:-e,right:e,top:e,bottom:-e,near:1,far:50});l.shadow.radius=5;l.shadow.blurSamples=12;l.shadow.bias=-.0004;l.shadow.normalBias=.03;s.add(l,l.target);return l};
