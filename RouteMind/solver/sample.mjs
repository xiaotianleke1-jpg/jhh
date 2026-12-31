// Original bounded routing challenges. Units are mil.
export function sample(count = 4) {
  if(![4,6,8,10].includes(count))throw Error('Expected 4, 6, 8 or 10 copper layers')
  const layers = [1,...Array.from({length:count-2},(_,i)=>15+i),2]
  const stackup = {copper: layers.map(id => ({id, name:'L'+id, role:'signal'}))}
  // Each lane on the larger boards must find two different inner
  // openings and terminate on the opposite face. All layers are allowed.
  const lanes=count<8?2:(count-2)/2, height=60+lanes*80
  const nets = Array.from('ABCD').slice(0,lanes)
  const obstacles = count === 4 ? [[150,16,10,210]] : count===6 ? [[100,15,10,210],[200,18,10,210]] :
    nets.flatMap((_,i)=>[[100,15+i,34+80*i,106+80*i],[200,15+lanes+i,34+80*i,106+80*i]])
  const tracks = obstacles.flatMap(([x,pass,y1,y2]) => layers.filter(l=>l!==pass).map(layer => ({
    primitiveId:'wall-'+layer+'-'+x+'-'+y1, net:'BLOCK', layer, width:4, points:[[x,y1],[x,y2]]
  })))
  const terminal = (ref,net,x,y,side=1) => ({
    ref, side, anchor:[x,y], locked:true, bbox:{minX:x-10,minY:y-10,maxX:x+10,maxY:y+10},
    pads:[{padNumber:'1',net,layer:side,center:[x,y],width:10,height:10,shape:'rect'}]
  })
  const components = nets.flatMap((net,i)=>[terminal('U'+i,net,30,70+80*i),terminal('J'+i,net,270,70+80*i,count<8?1:2)])
  const board = {schemaVersion:1,units:'mil',semanticHash:'jhh-demo-'+count,
    outline:{bbox:{minX:0,minY:0,maxX:300,maxY:height},points:[[0,0],[300,0],[300,height],[0,height]],source:'polygon'},
    rules:{clearance:5,trackTrack:5,copperToEdge:5,trackWidthMinimum:4,viaDiameter:16,viaDrill:8,source:'fixture'},
    stackup,components,tracks}
  const demands = nets.map((net,i)=>({id:net,net,from:'U'+i+'.1',to:'J'+i+'.1',width:4,layers:[...layers],maxVias:count===4?2:3}))
  const request = {schemaVersion:1,units:'mil',
    layout:{groups:[],fixedRefs:components.map(c=>c.ref),minGap:5,maxStates:10,maxCandidates:1},
    routing:{demands,step:10,maxDetour:20,maxStates:300000},maxStates:350000,maxCandidates:1}
  return {board,request}
}

// The terminals in a gap job are disks at measured tips, not physical pads.
export function gapSample(avoid=false) {
  const gap=sample(4)
  gap.board.tracks=[]
  gap.request.routing.maxDetour=40
  for(const [i,d] of gap.request.routing.demands.entries()){
    const y=70+80*i
    const fromId=d.id+'-a',toId=d.id+'-b'
    Object.assign(d,{layers:[16],maxVias:0,gap:{fromId,toId}})
    for(const [primitiveId,x,z] of [[fromId,15,30],[toId,270,285]])
      gap.board.tracks.push({primitiveId,net:d.net,layer:16,width:4,points:[[x,y],[z,y]]})
    for(const c of gap.board.components.slice(i*2,i*2+2))
      Object.assign(c.pads[0],{width:4,height:4,layer:16,shape:'circle'})
  }
  gap.board.semanticHash='jhh-sample-gaps'
  if(avoid)gap.board.regions=[{id:'avoid',kind:'rule',rules:['no-wires'],layer:16,
    points:[[130,60],[150,60],[150,80],[130,80]]}]
  return gap
}
