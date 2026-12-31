// Connect staggered rows of plated DIMM contacts. Each row specifies
// only permitted openings. Candidate elbows between rows come from the
// current board's obstacle mask and from earlier conductors in this row.
import {channelGrid} from './bus-grid.mjs'
import {joinEscape} from './inner-channel.mjs'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const point=(p,step)=>Number.isFinite(p)&&Math.abs(Math.round(p/step)-p/step)<1e-7
const make=(link,p)=>({...link,at:p,drill:{r:0}})
export function gateRows(rows,n,box,step=1){
 check(Array.isArray(rows)&&rows.length>=2&&rows.length<=12&&n>0&&n<=8&&step===1,'连接器开口数量或网格不符')
 const [x,y,X,Y]=box
 let prev
 for(const row of rows){
  check(Array.isArray(row)&&row.length===n+1&&row.every(v=>point(v,step))&&row[0]>x&&row[0]<X&&
   row.slice(1).every(v=>v>y&&v<Y)&&new Set(row.slice(1)).size===n,'连接器开口重复、越界或不在网格内')
  if(prev){
   const d=row[0]-prev[0]
   check(d>0&&d<=480&&row.slice(1).every((v,i)=>Math.abs(v-prev[i+1])<=d-2),'连接器开口之间无法使用平直引线')
  }
  prev=row
 }
}

function bridge(grid,rows,names,r){
 const mask=grid.prepare(null,[]).slice()
 const clear=([x,y])=>{
  const idx=grid.index([x,y])
  if(mask[idx]!==0)return false
  const p=grid.xy(idx)
  return p[0]===x&&p[1]===y
 }
 const free=(a,b)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1]
  for(let j=0;j<=dx;j++)if(!clear([a[0]+j,a[1]+j*Math.sign(dy)]))return false
  return true
 }
 const result=[]
 for(const [i,net] of names.entries()){
  const path=[]
  for(let j=1;j<rows.length;j++){
   const a=rows[j-1],b=rows[j],from=[a[0],a[i+1]],to=[b[0],b[i+1]]
   if(!path.length)path.push(from)
   const d=Math.abs(to[1]-from[1])
   if(!d)check(free(from,to),'连接器直通孔隙被占用 '+net)
   else{
    // On the inside of an ascending pair, turn early. Reverse that
    // choice on the descending leg to keep the two diagonal runs apart.
    const early=(to[1]>from[1])===(i%2===0)
    const start=early?a[0]+1:b[0]-d-1
    let turn
    for(let k=0;k<b[0]-a[0]-d-1;k++){
     const x=start+(early?k:-k)
     const p=[x,from[1]],q=[x+d,to[1]]
     if(free(from,p)&&free(p,q)&&free(q,to)){turn=[p,q];break}
    }
    check(turn,'连接器斜向通道被占用 '+net)
    path.push(...turn)
   }
   path.push(to)
  }
  const clean=joinEscape([path[0]],path)
  check(clean,'连接器通道折返 '+net)
  result.push({net,path:clean})
  grid.paint(mask,clean,grid.radius(r.widthMil/2,r.clearanceMil))
 }
 return result
}
export function terminalEnds(guide,plan,scope,r,tools){
 const {nets,rows,order}=guide
 gateRows(rows,nets.length,scope.box,r.stepMil)
 const links=nets.map(net=>plan.links.find(t=>t.net===net))
 check(links.every(Boolean)&&new Set(nets).size===links.length&&order.length===links.length&&
  new Set(order).size===links.length&&order.every(k=>Number.isInteger(k)&&links[k]),'连接器顺序或网络不符')
 const remaining=plan.links.filter(t=>!links.includes(t))
 const db={...scope.db,features:scope.db.features.concat(remaining.map(t=>t.pad)),
  shapes:scope.db.shapes.concat(scope.anchors??[])}
 const constraints={...r,marginMil:80}
 // This first grid only tests the openings. Put each placeholder on
 // its physical pad so that no search port is itself a copper obstacle.
 const tasks=links.map(t=>make(t,t.pad.center))
 const open=channelGrid(db,tasks,constraints,rows.flatMap(row=>row.slice(1).map(y=>[row[0],y])))
 const paths=bridge(open,rows,nets,r)
 const ends=links.map((t,i)=>make(t,paths[i].path.at(-1)))
 const grid=channelGrid(db,ends,constraints),trails=[]
 for(const i of order){
  const link=links[i],other=paths.filter((_,j)=>i!==j).concat(trails)
  const found=grid.solve(ends[i],other,{bias:1.06,bend:.2})
  check(found.path&&found.path.length>2,'连接器末端未到达焊盘 '+link.net)
  tools.snap(found.path.reverse(),link.pad.center)
  const path=joinEscape(paths[i].path,found.path.reverse())
  check(path,'连接器出口折返 '+link.net)
  trails.push({net:link.net,path,link})
 }
 tools.inspect(trails.map(t=>({...t,link:{...t.link,at:t.path[0]}})))
 return trails
}
