// Keep the directed plan and its geometry separate. The limited return edges
// are drawn last and never participate in the forward traversal.
function path(points) {
 const unique=points.filter(([x,y],i)=>!i||x!==points[i-1][0]||y!==points[i-1][1])
 let d='M'+unique[0].join(' ')
 for(let i=1;i<unique.length-1;i++){
   const [x,y]=unique[i],[a,b]=unique[i-1],[c,e]=unique[i+1]
   const r=Math.min(9,(Math.abs(a-x)+Math.abs(b-y))/2,(Math.abs(c-x)+Math.abs(e-y))/2)
   d+='L'+(x+r*Math.sign(a-x))+' '+(y+r*Math.sign(b-y))+'Q'+x+' '+y+' '+(x+r*Math.sign(c-x))+' '+(y+r*Math.sign(e-y))
 }
 if(unique.length>1)d+='L'+unique.at(-1).join(' ')
 return d
}

function rowsFor(steps) {
 const rows=[]
 for(let i=0;i<steps.length;i++){
   const nodes=steps[i].nodes,first=nodes[0],next=steps[i+1]?.nodes[0]
   if(first.repairOnly&&next?.loop?.target===first.id){
     // A repair-only node is deliberately bypassed on the first pass.
     rows.push({mode:'repair',nodes:[next,first]})
     i++
   }else if(nodes.length>1){
     rows.push({mode:'parallel',nodes})
   }else{
     const last=rows.at(-1)
     if(last?.mode==='series'&&last.nodes.length<3&&!last.nodes.at(-1).loop)last.nodes.push(first)
     else rows.push({mode:'series',nodes:[first]})
   }
 }
 return rows
}

export function layout(steps,available,availableHeight=720) {
 const rows=rowsFor(steps)
 const maxCount=Math.max(1,...rows.map(r=>r.nodes.length))
 const dense=available<590
 const mid=!dense&&available<792
 const gap=dense?17:mid?29:50
 const parallelStarts=new Set(steps.filter(s=>s.nodes.length>1).map(s=>s.nodes[0].id))
 const returnsToGroup=steps.some(s=>parallelStarts.has(s.nodes[0].loop?.target))
 const gutter=dense?(returnsToGroup?30:20):38
 const columns=Math.max(1,Math.min(3,maxCount))
 const width=Math.min(dense?145:mid?176:240,Math.max(dense?96:mid?146:176,Math.floor((available-2*gutter-(columns-1)*gap)/columns)))
 const short=availableHeight<575
 const height=dense?70:short?69:78
 const rowGap=short||dense?13:17
 const split=short||dense?32:38
 const join=short||dense?17:21
 const fullWidth=(width+gap)*maxCount-gap+gutter*2
 const center=fullWidth/2
 const cards=[],edges=[],bands=[],loops=[]
 const cardMap=new Map()
 const edge=(from,to,points,opts={})=>edges.push({from,to,d:path(points),...opts})
 let y=0,previous
 for(const row of rows){
   const {mode,nodes}=row
   const parallel=mode==='parallel',repair=mode==='repair'
   // Leave the parallel header clear. A later group splits below its label;
   // a first group has no incoming edge, so it needs no fork at all.
   const head=parallel&&previous?43:27
   const inlet=parallel?head+9:split
   const yGap=(previous?.parallel?join+9:rowGap)+(parallel||repair?inlet+3:rowGap)
   y+=previous?yGap:parallel||repair?split+2:rowGap
   const dx=width+(repair?Math.max(gap,dense?32:70):gap)
   const positions=nodes.map((node,i)=>{
     const cx=center+(i-(nodes.length-1)/2)*dx
     const card={node,cx,cy:y+height/2,x:cx-width/2,y,w:width,h:height,parallel}
     cards.push(card)
     cardMap.set(node.id,card)
     return card
   })
   const entry=positions[0],exit=repair?entry:positions.at(-1)
   if(parallel||repair){
     const left=entry.x-10,right=positions.at(-1).x+width+10
     bands.push({mode,nodes,x:left,y:y-head,w:right-left,h:height+head+7})
   }
   if(previous){
     const a=previous.exit,b=entry
     const splitY=y-inlet,joinY=a.y+height+join
     const top=previous.parallel?joinY:a.y+height
     const bottom=parallel?splitY:y
     const x1=previous.parallel?center:a.cx
     const x2=parallel?center:b.cx
     const bar=top+(bottom-top)/2
     edge(a.node,b.node,[[x1,top],[x1,bar],[x2,bar],[x2,bottom]],{noArrow:parallel,join:previous.parallel?previous.nodes:null,destinations:parallel?nodes:null})
   }
   if(parallel){
     const forkY=y-14
     if(previous)edge(previous.exit.node,null,[[center,y-inlet],[center,forkY]],{noArrow:true,join:previous.parallel?previous.nodes:null,destinations:nodes})
     for(const c of positions){
       if(previous)edge(previous.exit.node,c.node,[[center,forkY],[c.cx,forkY],[c.cx,y]],{join:previous.parallel?previous.nodes:null})
       if(row!==rows.at(-1))edge(c.node,null,[[c.cx,y+height],[c.cx,y+height+join],[center,y+height+join]],{noArrow:true})
     }
   }else if(repair){
     const a=entry,b=positions[1],cy=a.cy
     edge(a.node,b.node,[[a.x+width,cy-10],[b.x,cy-10]],{repeat:true})
     edge(b.node,a.node,[[b.x,cy+10],[a.x+width,cy+10]],{repeat:true})
   }else{
     positions.slice(1).forEach((c,i)=>{
       const last=positions[i]
       edge(last.node,c.node,[[last.x+width,last.cy],[c.x,c.cy]])
     })
   }
   for(const c of positions){
     if(!c.node.loop||repair)continue
     const target=cardMap.get(c.node.loop.target)
     if(!target)continue
     const lane=fullWidth-5
     let points
     if(target.y===c.y){
       points=[[c.cx,c.y+height],[c.cx,c.y+height+16],[target.cx,c.y+height+16],[target.cx,c.y+height]]
     }else if(target.parallel){
       // End at the group's return label, away from every branch card.
       const group=bands.find(b=>b.nodes[0].id===target.node.id)
       group.check=c.node
       const labelY=group.y+13
       points=[[c.x+width,c.cy],[lane,c.cy],[lane,labelY],[group.x+group.w+1,labelY]]
     }else{
       points=[[c.x+width,c.cy],[lane,c.cy],[lane,target.y-14],[target.cx+12,target.y-14],[target.cx+12,target.y]]
     }
     edge(c.node,target.node,points,{repeat:true})
     loops.push({from:c.node.id,to:target.node.id})
   }
   previous={parallel,exit,nodes}
   y+=height
 }
 return {cards,edges,bands,loops,dense,width:fullWidth,height:y+19}
}
