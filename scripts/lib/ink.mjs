// Draws shapes (scripts/ui-icons.config.mjs) as if with a brush pen: thick and thin, a little loose,
// over a wash of colour. The same shapes always give the same drawing.
let seed=1;const R=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296},rr=(a,b)=>a+(b-a)*R();
const hash=s=>[...s].reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7);
const D=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const ang=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0]),turn=(a,b)=>{const x=Math.abs(a-b)%(2*Math.PI);return x>Math.PI?2*Math.PI-x:x};
// A path as points about .6 apart.
function sample(d){
  const raw=[];let p=[0,0],start=p;
  const to=(f,n)=>{for(let i=1;i<=n;i++)raw.push(f(i/n))},lerp=q=>{const o=p;to(t=>[o[0]+(q[0]-o[0])*t,o[1]+(q[1]-o[1])*t],8)};
  for(const[,c,args]of d.matchAll(/([MLHVCQAZ])([^MLHVCQAZ]*)/g)){
    const v=(args.match(/-?[\d.]+/g)??[]).map(Number),n={M:2,L:2,H:1,V:1,C:6,Q:4,A:7,Z:0}[c];
    for(let i=0;i<(n?v.length:1);i+=n||1){const a=v.slice(i,i+n);let q;const o=p;
      if(c==='M'){q=start=a;raw.push(q)}
      else if(c==='L'||c==='H'||c==='V'||c==='Z'){q=c==='L'?a:c==='H'?[a[0],p[1]]:c==='V'?[p[0],a[0]]:start;if(D(p,q)>.05)lerp(q)}
      else if(c==='Q'){q=a.slice(2);to(t=>{const u=1-t;return[0,1].map(k=>u*u*o[k]+2*u*t*a[k]+t*t*a[k+2])},40)}
      else if(c==='C'){q=a.slice(4);to(t=>{const u=1-t;return[0,1].map(k=>u*u*u*o[k]+3*u*u*t*a[k]+3*u*t*t*a[k+2]+t*t*t*a[k+4])},60)}
      else{const r=a[0],big=a[3],sw=a[4];q=[a[5],a[6]];const h=D(o,q)/2,m=[(o[0]+q[0])/2,(o[1]+q[1])/2],k=Math.sqrt(Math.max(0,r*r-h*h))*(big===sw?-1:1)/(h||1);
        const cx=m[0]-k*(q[1]-o[1])/2,cy=m[1]+k*(q[0]-o[0])/2,a0=ang([cx,cy],o);let da=ang([cx,cy],q)-a0;if(sw&&da<0)da+=2*Math.PI;if(!sw&&da>0)da-=2*Math.PI;
        const rad=D([cx,cy],o);to(t=>[cx+rad*Math.cos(a0+da*t),cy+rad*Math.sin(a0+da*t)],90)}
      p=q}
  }
  const L=raw.slice(1).reduce((s,q,i)=>s+D(raw[i],q),0),n=Math.max(4,Math.round(L/.6)),out=[raw[0]];let s=0,j=1;
  for(let i=1;i<n;i++){const want=L*i/n;while(j<raw.length-1&&s+D(raw[j-1],raw[j])<want){s+=D(raw[j-1],raw[j]);j++}const l=D(raw[j-1],raw[j])||1,t=(want-s)/l;out.push([0,1].map(k=>raw[j-1][k]+(raw[j][k]-raw[j-1][k])*t))}
  return[...out,raw.at(-1)];
}
// One brush stroke between sharp corners.
function strokes(p,closed){
  const n=p.length,cut=[];
  for(let i=2;i<n-2;i++)if(turn(ang(p[i-2],p[i-1]),ang(p[i+1],p[i+2]))>.62&&(!cut.length||i-cut.at(-1)>3)){let best=i,bv=0;for(let j=i;j<Math.min(i+4,n-1);j++){const v=turn(ang(p[j-1],p[j]),ang(p[j],p[j+1]));if(v>bv){bv=v;best=j}}cut.push(best)}
  if(!cut.length)return[{p,loop:closed}];
  const parts=[];let a=0;for(const c of[...cut,n-1]){if(c-a>1)parts.push(p.slice(a,c+1));a=c}
  if(closed&&parts.length>1&&turn(ang(p[0],p[1]),ang(p[n-2],p[n-1]))<.62)parts[0]=[...parts.pop(),...parts[0].slice(1)];
  return parts.map(p=>({p,loop:false}));
}
const inside=(p,g)=>{let c=false;for(let i=0,j=g.length-1;i<g.length;j=i++){const[a,b]=g[i],[x,y]=g[j];if((b>p[1])!==(y>p[1])&&p[0]<(x-a)*(p[1]-b)/(y-b)+a)c=!c}return c};
// The stretches of a stroke not hidden behind the bodies in front.
function visible(p,fronts){const out=[];let cur=[];for(const q of p){if(fronts.some(g=>inside(q,g)&&Math.min(...g.map(z=>D(q,z)))>1e-6)){if(cur.length>3)out.push(cur);cur=[]}else cur.push(q)}if(cur.length>3)out.push(cur);return out}
const noise=step=>{const v=Array.from({length:200},()=>rr(-1,1));return s=>{const x=s/step,i=Math.floor(x),t=x-i,u=t*t*(3-2*t);return v[i%200]*(1-u)+v[(i+1)%200]*u}};
// Fewer points (Douglas-Peucker), then a closed curve through the midpoints, in tenths of a unit.
function thin(p,e){const keep=new Set([0,p.length-1]),go=(a,b)=>{let m=0,k=0;const l=D(p[a],p[b])||1e-9;for(let i=a+1;i<b;i++){const v=l<1e-6?D(p[a],p[i]):Math.abs((p[b][0]-p[a][0])*(p[a][1]-p[i][1])-(p[a][0]-p[i][0])*(p[b][1]-p[a][1]))/l;if(v>m){m=v;k=i}}if(m>e||b-a>16){k||=a+b>>1;if(k>a&&k<b){keep.add(k);go(a,k);go(k,b)}}};const h=p.length>>1;keep.add(h);go(0,h);go(h,p.length-1);return[...keep].sort((a,b)=>a-b).map(i=>p[i])}
function curve(p,e=.15){
  p=thin(p,e);const n=p.length,r=q=>[Math.round(q[0]*10),Math.round(q[1]*10)],mid=i=>r([(p[i][0]+p[(i+1)%n][0])/2,(p[i][1]+p[(i+1)%n][1])/2]);
  let at=mid(n-1),s=`M${at.join(' ')}`;const j=(...v)=>v.map((x,i)=>(i&&x>=0?' ':'')+x).join('');
  for(let i=0;i<n;i++){const c=r(p[i]),m=mid(i);s+=`q${j(c[0]-at[0],c[1]-at[1],m[0]-at[0],m[1]-at[1])}`;at=m}
  return s+'z';
}
// Thick and thin with direction, tapered ends, a slight wobble.
function brush(p,w,loop){
  if(loop)p=[...p,...p.slice(1,7)]; // the stroke runs past where it began
  const L=p.slice(1).reduce((s,q,i)=>s+D(p[i],q),0),n1=noise(7),n2=noise(5),a=[],b=[];let s=0;
  p.forEach((q,i)=>{if(i)s+=D(p[i-1],q);const t=ang(p[Math.max(0,i-1)],p[Math.min(p.length-1,i+1)]),nib=.6+.62*Math.abs(Math.sin(t+.55));
    const h=w/2*nib*Math.sqrt(Math.min(1,(s+w*.38)/(w*1.3))*Math.min(1,(L-s+w*.2)/(w*(L>16?3.2:1.7))))*(1+.13*n1(s)),o=.28*n2(s),nx=-Math.sin(t),ny=Math.cos(t);
    a.push([q[0]+nx*(o+h),q[1]+ny*(o+h)]);b.push([q[0]+nx*(o-h),q[1]+ny*(o-h)])});
  return curve([...a,...b.reverse()]);
}
// The colour under the lines: a little loose, printed slightly off.
function wash(g){const n=noise(6),c=[0,1].map(k=>g.reduce((s,p)=>s+p[k],0)/g.length);let s=0;return curve(g.slice(0,-1).map((p,i)=>{if(i)s+=.6;const v=D(c,p)||1,k=(-.4+.9*n(s))/v;return[p[0]+1.3+(p[0]-c[0])*k,p[1]+1.1+(p[1]-c[1])*k]}),.16)}
// An icon as [[colour, path], …]; the last, 'line', is the ink.
export function ink(name,parts){
  seed=hash('ink'+name);const E=parts.map(e=>({...e,g:e.t==='b'?sample(e.d):null})),out=[];let line='';
  E.forEach((e,i)=>{const fronts=E.slice(i+1).filter(x=>x.g&&!x.k&&!x.k2).map(x=>x.g),knock=e.k||e.k2;
    if(e.t==='d'){line+=curve([0,1,2,3,4,5].map(i=>[e.x+e.r*1.3*Math.cos(i*1.05),e.y+e.r*1.3*Math.sin(i*1.05)]),.01);return}
    if(e.t==='b')out.push([e.c,wash(e.g)]);
    const w=e.t==='b'?(knock?2.6:3.7):(e.k?2.9:3.7)*(e.w??1);
    for(const d of e.t==='b'?[e.d]:e.d.match(/M[^M]*/g)){const all=e.t==='b'?e.g:sample(d);for(const{p,loop}of strokes(all,/Z\s*$/.test(d)))for(const v of visible(p,fronts))line+=brush(v,w,loop&&v.length===p.length)}});
  return[...out,['line',line]];
}
