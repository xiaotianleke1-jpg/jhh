import {readFileSync} from 'node:fs';
export function pairWindow(board,request,report){
  const batch=Array.isArray(request),tasks=batch?request:[request],jobs=report.jobs??[report];
  if(board.digest!==report.sha256||tasks.some(r=>r.sha256!==board.digest))throw Error('非同版布线任务');
  const all=[...board.shapes,...board.arcs,...board.features,...board.guards];
  if(batch&&report.candidateSha256)for(const [job,j] of jobs.entries())for(const leg of j.legs){
    const push=(id,a,b,r,layer,hole)=>all.push({job,id,a,b,r,layer,net:leg.net,value:{holeDiameter:hole},
      left:Math.min(a[0],b[0])-r,right:Math.max(a[0],b[0])+r,high:Math.max(a[1],b[1])+r,low:Math.min(a[1],b[1])-r});
    leg.ids.forEach((id,k)=>push(id,leg.path[k],leg.path[k+1],tasks[job].widthMil/2,leg.layers[k]));
    leg.vias.forEach(v=>push(v.id,v.at,v.at,tasks[job].through.diameterMil/2,null,tasks[job].through.holeMil));
  }
  const scenes=tasks.map((r,i)=>{
    const t=jobs[i],{layer,bounds:[x,y,X,Y]}=r;
    const layers=r.through?[...board.layers].filter(([,v])=>['TOP','BOTTOM','SIGNAL','PLANE','INTERNAL'].includes(v)).map(([id])=>id):[layer];
    const local=s=>(layers.includes(s.layer)||s.layer===null)&&s.right>=x&&s.left<=X&&s.high>=y&&s.low<=Y;
    const objects=all.filter(s=>s.job!==i&&local(s)).map(s=>({otherJob:s.job,layer:s.layer,id:s.id,label:s.label??s.reason,points:s.points,guard:s.guard,padding:s.padding,net:s.net,kind:s.kind??s.type,a:s.a,b:s.b,r:s.r,vertices:s.vertices,hole:s.value?.holeDiameter}));
    return {objects,layers,request:r,report:report.candidateSha256?t:{ignored:board.ignored.length,deleted:board.deleted,
      warning:'未输出候选。',reason:report.reason}};
  });
  return readFileSync(new URL('./pair-window.html',import.meta.url),'utf8')
    .replace('/*DATA*/',()=>JSON.stringify({batch,scenes}).replaceAll('<','\\u003c'));
}
