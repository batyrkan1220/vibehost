import {THREE,setup,sun,wear,mesh,M} from './lib.js';
const {r,s}=setup(600,720),cam=new THREE.PerspectiveCamera(26,600/720,.1,50);cam.position.set(0,.05,5.4);cam.lookAt(0,0,0);sun(s,-2.5,4,5,1.7,3,1024);s.add(new THREE.HemisphereLight(0xffffff,0xffe9dd,.35));
const bg=mesh(new THREE.PlaneGeometry(9,9),M(0xffffff,1),0,0,-.42,s);let cur;
window.shot=(k,c,b)=>{cur&&s.remove(cur);cur=wear(k,c,1.85);cur.rotation.set(-.08,-.34,.03);s.add(cur);bg.material.color.set(b);r.render(s,cam)};window.ok=1;
