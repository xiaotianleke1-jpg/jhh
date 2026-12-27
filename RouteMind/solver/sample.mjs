// Original bounded routing challenges. Units are mil.
export function sample(count = 4) {
  const layers = count === 4 ? [1,15,16,2] : [1,15,16,17,18,2]
  const stackup = {copper: layers.map(id => ({id, name:'L'+id, role:'signal'}))}
  const obstacles = count === 4 ? [[150,16]] : [[100,15],[200,18]]
  const tracks = obstacles.flatMap(([x,pass]) => layers.filter(l=>l!==pass).map(layer => ({
    primitiveId:'wall-'+layer+'-'+x, net:'BLOCK', layer, width:4, points:[[x,10],[x,210]]
  })))
  const terminal = (ref,net,x,y) => ({
    ref, side:1, anchor:[x,y], locked:true, bbox:{minX:x-10,minY:y-10,maxX:x+10,maxY:y+10},
    pads:[{padNumber:'1',net,layer:1,center:[x,y],width:10,height:10,shape:'rect'}]
  })
  const nets = ['A','B']
  const components = nets.flatMap((net,i)=>[terminal('U'+i,net,30,70+80*i),terminal('J'+i,net,270,70+80*i)])
  const board = {schemaVersion:1,units:'mil',semanticHash:'jhh-demo-'+count,
    outline:{bbox:{minX:0,minY:0,maxX:300,maxY:220},points:[[0,0],[300,0],[300,220],[0,220]],source:'polygon'},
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
