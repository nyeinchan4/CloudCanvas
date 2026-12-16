export const overlaps=(a,b,gap=6)=>a.x<b.x+b.w+gap&&b.x<a.x+a.w+gap&&a.y<b.y+b.h+gap&&b.y<a.y+a.h+gap
// Resolve moves in parent coordinates. Unmoved siblings reserve their slots.
export function place(items,offsets,preview){
 const groups=new Map()
 for(const b of items){
  const siblings=groups.get(b.parent)||[]
  siblings.push(b);groups.set(b.parent,siblings)
 }
 for(const [p,siblings] of groups){
  for(const b of siblings){
   b.dx=p?.dx||0;b.dy=p?.dy||0;b.x+=b.dx;b.y+=b.dy
  }
  for(const b of siblings){
   const pair=Object.hasOwn(offsets,b.key)&&offsets[b.key]
   if(!Array.isArray(pair)||!pair.every(Number.isFinite))continue
   const minX=p?p.x+4:8,minY=p?p.y+(p.n?58:30):42
   const maxX=p?p.x+p.w-b.w-4:Infinity,maxY=p?p.y+p.h-b.h-4:Infinity
   const x=Math.max(minX,Math.min(maxX,b.x+pair[0])),y=Math.max(minY,Math.min(maxY,b.y+pair[1]))
   const candidates=[{x,y}],others=siblings.filter(t=>t!==b)
   if(preview!==b.key){
    for(const t of others.filter(t=>overlaps({...b,x,y},t))){
     candidates.push({x:t.x-b.w-12,y},{x:t.x+t.w+12,y},{x,y:t.y-b.h-12},{x,y:t.y+t.h+12})
    }
    const distance=t=>Math.hypot(t.x-x,t.y-y)
    candidates.sort((a,b)=>distance(a)-distance(b))
   }
   const best=candidates.find(c=>c.x>=minX&&c.x<=maxX&&c.y>=minY&&c.y<=maxY&&(preview===b.key||!others.some(t=>overlaps({...b,...c},t))))
   if(best){b.dx+=best.x-b.x;b.dy+=best.y-b.y;Object.assign(b,best)}
  }
 }
}
// Route on a shared grid. Reserve resource bodies and group headings, leaving the container interiors open.
export function router(plan){
 const step=6,cols=Math.ceil(plan.w/step)+1,rows=Math.ceil(plan.h/step)+1
 const count=cols*rows
 if(count>4000000)return ()=>null
 const blocked=new Uint8Array(count),prev=new Int32Array(count),visited=new Uint32Array(count),queue=new Int32Array(count)
 let stamp=0
 const box=b=>({x:b.x,y:b.y,w:b.kind==='vpc'?Math.min(b.w,220):b.w,h:plan.mode==='architecture'&&b.kind==='card'?b.h:b.n?56:28})
 const at=(x,y)=>y*cols+x
 for(const item of plan.items){
  const b=box(item)
  for(let y=Math.ceil((b.y-2)/step);y<=Math.floor((b.y+b.h+2)/step);y++)
   blocked.fill(1,at(Math.ceil((b.x-2)/step),y),at(Math.floor((b.x+b.w+2)/step)+1,y))
 }
 function ports(item){
  const {x,y,w,h}=box(item),cx=Math.round((x+w/2)/step),cy=Math.round((y+h/2)/step)
  return [[at(cx,Math.floor((y-3)/step)),[cx*step,y]],[at(cx,Math.ceil((y+h+3)/step)),[cx*step,y+h]],[at(Math.floor((x-3)/step),cy),[x,cy*step]],[at(Math.ceil((x+w+3)/step),cy),[x+w,cy*step]]].filter(([i])=>!blocked[i]&&i>=0&&i<count)
 }
 const steps=[1,-1,cols,-cols]
 return (a,b)=>{
  if(a===b)return null
  stamp++
  let head=0,tail=0
  const start=new Map(ports(a)),end=new Map(ports(b))
  for(const i of start.keys()){queue[tail++]=i;visited[i]=stamp;prev[i]=-1}
  while(head<tail){
   let i=queue[head++]
   if(end.has(i)){
    const pts=[end.get(i)]
    let last=0
    while(i!==-1){
     const j=prev[i],d=i-j
     if(d!==last)pts.push([i%cols*step,Math.floor(i/cols)*step])
     if(j===-1)pts.push(start.get(i))
     last=d;i=j
    }
    return 'M'+pts.reverse().join('L')
   }
   const straight=i-prev[i]
   for(let k=-1;k<4;k++){
    const d=k<0?straight:steps[k]
    if(k<0&&prev[i]<0||d===1&&i%cols===cols-1||d===-1&&i%cols===0)continue
    const j=i+d
    if(j<0||j>=count||visited[j]===stamp||blocked[j])continue
    visited[j]=stamp;prev[j]=i;queue[tail++]=j
   }
  }
  return null
 }
}
