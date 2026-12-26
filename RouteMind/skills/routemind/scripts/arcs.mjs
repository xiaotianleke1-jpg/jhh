// EasyEDA Pro DOT arcs in Cartesian mil coordinates. Only the display and
// exclusion envelopes use chords. The reported length and distances are analytic.
const hypot=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const tau=2*Math.PI;
const point=(arc,u)=>[arc.center[0]+arc.radius*Math.cos(u),arc.center[1]+arc.radius*Math.sin(u)];
const bearing=(a,p)=>Math.atan2(p[1]-a.center[1],p[0]-a.center[0]);
function angleIn(a,u){
  const turn=((u-a.start)*Math.sign(a.sweep)%tau+tau)%tau;
  return turn<=Math.abs(a.sweep)+1e-11||turn>=tau-1e-11;
}
function pointGap(a,p){
  if(angleIn(a,bearing(a,p)))return Math.abs(hypot(p,a.center)-a.radius);
  return Math.min(hypot(p,a.a),hypot(p,a.b));
}
export function arcGeometry(a,b,angle){
  const chord=hypot(a,b);
  if(![...a,...b,angle,chord].every(Number.isFinite)||chord<1e-8||Math.abs(angle)<1e-6||Math.abs(angle)>=360)
    throw Error('无效圆弧端点或角度');
  const sweep=angle*Math.PI/180,k=2*Math.tan(sweep/2);
  const center=[(a[0]+b[0])/2-(b[1]-a[1])/k,(a[1]+b[1])/2+(b[0]-a[0])/k];
  const radius=chord/(2*Math.abs(Math.sin(sweep/2))),start=Math.atan2(a[1]-center[1],a[0]-center[0]);
  if(![...center,radius,start].every(Number.isFinite)||radius>1e8)throw Error('超出圆弧精度范围');
  return {a,b,sweep,center,radius,start,arcLength:radius*Math.abs(sweep)};
}
export function chords(arc,tolerance=.01){
  const n=Math.max(1,Math.ceil(Math.abs(arc.sweep)/Math.min(Math.PI/12,Math.sqrt(8*tolerance/arc.radius))));
  if(!Number.isFinite(n)||n>8192)throw Error('圆弧过长或采样精度无效');
  const points=Array.from({length:n+1},(_,i)=>i===0?arc.a:i===n?arc.b:point(arc,arc.start+i*arc.sweep/n));
  // 1-cos(x) <= x*x/2. The tube of this radius contains the entire arc.
  return {points,error:arc.radius*(arc.sweep/n)**2/8+1e-8};
}
export function copperArc(id,v){
  if(v.arcType!=='DOT'||!Number.isFinite(v.width)||v.width<=0||typeof v.netName!=='string')throw Error('仅支持两点铜弧');
  const arc=arcGeometry([v.startX,v.startY],[v.endX,v.endY],v.angle);
  const {points,error}=chords(arc),r=v.width/2;
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),m=r+error;
  return {...arc,id,value:v,type:'ARC',net:v.netName,layer:v.layerId,r,via:false,points,error,
    left:Math.min(...xs)-m,right:Math.max(...xs)+m,low:Math.min(...ys)-m,high:Math.max(...ys)+m};
}
function segmentGap(arc,s,lineDistance){
  const {a,b}=s;
  let best=Math.min(pointGap(arc,a),pointGap(arc,b),
    lineDistance(a,b,arc.a,arc.a),lineDistance(a,b,arc.b,arc.b));
  const len=hypot(a,b);
  if(!len)return best;
  const dx=(b[0]-a[0])/len,dy=(b[1]-a[1])/len;
  const x=arc.center[0]-a[0],y=arc.center[1]-a[1];
  const along=x*dx+y*dy,perp=x*dy-y*dx;
  if(along>=0&&along<=len){
    for(const sign of [-1,1]){
      if(angleIn(arc,Math.atan2(dx*sign,-dy*sign)))best=Math.min(best,Math.abs(perp-sign*arc.radius));
    }
  }
  const disc=arc.radius**2-perp**2;
  if(disc>=0)for(const t of [along-Math.sqrt(disc),along+Math.sqrt(disc)]){
    if(t>=0&&t<=len&&angleIn(arc,bearing(arc,[a[0]+dx*t,a[1]+dy*t])))return 0;
  }
  return best;
}
function bothGap(a,b){
  let best=Math.min(pointGap(a,b.a),pointGap(a,b.b),pointGap(b,a.a),pointGap(b,a.b));
  const d=hypot(a.center,b.center);
  if(d===0)return best;
  // Interior extrema lie on the centre line, or at circle intersections.
  const u=bearing(a,b.center);
  for(const x of [u,u+Math.PI])for(const y of [u,u+Math.PI])
    if(angleIn(a,x)&&angleIn(b,y))best=Math.min(best,hypot(point(a,x),point(b,y)));
  if(Math.abs(a.radius-b.radius)<=d&&d<=a.radius+b.radius){
    const offset=Math.acos(Math.max(-1,Math.min(1,(d*d+a.radius**2-b.radius**2)/(2*d*a.radius))));
    for(const t of [u-offset,u+offset])if(angleIn(a,t)&&angleIn(b,bearing(b,point(a,t))))return 0;
  }
  return best;
}
export function trackDistance(a,b,lineDistance){
  if(a.type==='ARC')return b.type==='ARC'?bothGap(a,b):segmentGap(a,b,lineDistance);
  if(b.type==='ARC')return segmentGap(b,a,lineDistance);
  return lineDistance(a.a,a.b,b.a,b.b);
}
