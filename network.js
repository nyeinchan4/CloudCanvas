import {place,router} from './geometry.js'
import {aws} from './aws.js'
export const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const trim=(s,l=20)=>s.length>l?s.slice(0,l-1)+'…':s
const groupBy=(array,key)=>{
 const map=new Map()
 for(const n of array){const k=key(n);if(!map.has(k))map.set(k,[]);map.get(k).push(n)}
 return map
}
function category({type}){
 const [,service,resource]=type.split('::')
 if(service==='EC2'){
  if(/Route|Gateway|EIP/.test(resource))return 'Routing & gateways'
  if(/SecurityGroup|NetworkAcl|Endpoint/.test(resource))return 'Security & endpoints'
  if(/VPC|Subnet|NetworkInterface/.test(resource))return 'Virtual networks'
  return 'Compute'
 }
 if(['IAM','KMS','SecretsManager','ACM','WAFv2'].includes(service))return 'Identity & security'
 if(['S3','RDS','DynamoDB','EFS','ElastiCache'].includes(service))return 'Data & storage'
 if(['Lambda','ECS','ECR','EKS','AutoScaling'].includes(service))return 'Compute & containers'
 return service||'Other resources'
}
export function layout(nodes,mode,offsets={},preview=null){
 const data=[...nodes.values()],items=[],edges=[]
 function add(key,title,kind,x,y,w,h,parent=null,n=null){
  const b={key,title,kind,x,y,w,h,parent,n}
  items.push(b);return b
 }
 function cards(list,x,y,parent,cols){
  list.forEach((n,i)=>add(n.id,n.id,'card',x+i%cols*212,y+Math.floor(i/cols)*84,184,56,parent,n))
  return list.length?Math.ceil(list.length/cols)*84:0
 }
 let y=56
 if(mode==='overview'){
  const groups=[...groupBy(data,n=>n.source||category(n))].sort((a,b)=>b[1].length-a[1].length)
  const columns=groups.length>1&&data.length>5?2:1
  const width=Math.min(8,Math.max(2,Math.ceil(Math.sqrt(data.length)/columns)))
  const levels=Array(columns).fill(y)
  for(const [title,list] of groups){
   const col=levels.indexOf(Math.min(...levels))
   const box=add('@overview'+col+'-'+levels[col],title+' · '+list.length,'lane',24+col*(width*212+32),levels[col],width*212+6,0)
   box.h=30+cards(list,box.x+16,box.y+38,box,width)
   levels[col]+=box.h+18
  }
 }else if(mode==='dependencies'){
  let todo=data,done=new Set()
  const cols=Math.max(2,Math.min(6,Math.ceil(Math.sqrt(data.length))))
  while(todo.length){
   let row=todo.filter(n=>[...n.deps].every(d=>done.has(d)))
   if(!row.length)row=[todo[0]]
   // Place related resources close to the horizontal center of their dependencies.
   const centers=new Map(items.map(i=>[i.key,i.x]))
   const center=n=>{const xs=[...n.deps].map(k=>centers.get(k)).filter(Number.isFinite);return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0}
   row.sort((a,b)=>center(a)-center(b))
   row.forEach(n=>done.add(n.id))
   y+=cards(row,30+Math.max(0,cols-row.length)*106,y,null,cols)+28
   todo=todo.filter(n=>!done.has(n.id))
  }
 }else{
  const vpcs=groupBy(data,n=>n.vpc||(n.subnet?'@unresolved':'@outside'))
  for(const [key,list] of [...vpcs].sort(([a],[b])=>Number(a==='@outside')-Number(b==='@outside'))){
   if(key==='@outside')continue
   const vpc=nodes.get(key),subs=list.filter(n=>n.subnet===n.id)
   const zones=groupBy(subs,n=>n.zone)
   const shared=list.filter(n=>n!==vpc&&!n.subnet)
   const side=zones.size>0&&zones.size<=3&&shared.length>=7
   const cols=side?zones.size:Math.min(5,Math.max(2,zones.size,Math.ceil(Math.sqrt(shared.length))))
   const sharedCols=Math.min(5,Math.max(2,Math.ceil(shared.length/6)))
   const zoneWidth=zones.size===1?308:248
   const outer=add(vpc?.id||'@unknown',vpc?.id||'External or unresolved VPC','vpc',24,y,cols*zoneWidth+18+(side?sharedCols*212+28:0),0,null,vpc)
   y+=60
   const start=y,zoneList=[...zones].sort(([a],[b])=>a.localeCompare(b))
   const members=groupBy(list.filter(n=>n.subnet&&n.subnet!==n.id),n=>n.subnet)
   const rank=s=>s.kind==='public'?0:s.kind==='private'?1:2
   for(let r=0;r<zoneList.length;r+=cols){
    const row=zoneList.slice(r,r+cols)
    const lanes=row.map(([name,ss],j)=>{
     const x=44+(j+(cols-row.length)/2)*zoneWidth
     return {box:add('@zone'+items.length,name,'zone',x,y,zoneWidth-22,0,outer),ss}
    })
    let top=y+40
    // Reserve the same tier height across zones, including asymmetric NAT placement.
    for(const tier of [0,1,2]){
     let bottom=top
     for(const {box,ss} of lanes){
      let cursor=top
      for(const s of ss.filter(s=>rank(s)===tier)){
       const children=members.get(s.id)||[]
       const sub=add(s.id,s.id,'subnet',box.x+11,cursor,204,60+children.length*82,box,s)
       children.forEach((m,k)=>add(m.id,m.id,'card',sub.x+10,cursor+74+k*82,184,56,sub,m))
       cursor+=sub.h+14
      }
      bottom=Math.max(bottom,cursor)
     }
     top=bottom
    }
    for(const {box} of lanes)box.h=top-y
    y=top+20
   }
   if(shared.length){
    const x=side?44+cols*zoneWidth:44
    const box=add('@shared'+items.length,'Shared VPC resources','lane',x,side?start:y,outer.x+outer.w-x-20,0,outer)
    const count=Math.floor((box.w-4)/212)
    shared.sort((a,b)=>a.type.localeCompare(b.type)||a.id.localeCompare(b.id))
    box.h=36+cards(shared,box.x+16,box.y+38,box,count)
    y=Math.max(y,box.y+box.h+14)
   }
   outer.h=y-outer.y+4;y+=36
  }
  const rest=vpcs.get('@outside')||[]
  if(rest.length){
   const cols=Math.min(5,Math.max(2,Math.ceil(Math.sqrt(rest.length))))
   let box=add('@rest','Regional & unassigned resources','lane',24,y,cols*212+10,0)
   box.h=36+cards(rest,42,y+38,box,cols)
  }
 }
 place(items,offsets,preview)
 const lookup=new Map(items.filter(b=>b.n).map(b=>[b.key,b]))
 for(const n of data)for(const id of n.deps)edges.push({from:lookup.get(n.id),to:lookup.get(id),title:[...new Set(n.links.filter(l=>l.id===id).map(l=>l.via))].join(', ')})
 const w=Math.max(490,...items.map(b=>b.x+b.w+24)),h=Math.max(...items.map(b=>b.y+b.h+28))
 return {w,h,items,edges,mode,preview}
}
function route(a,b){
 const x=a.x+a.w/2,y=a.y+28,u=b.x+b.w/2,v=b.y+28
 if(a===b)return 'M'+x+' '+a.y+'c45 -31 72 14 20 0'
 const dir=u>=x?1:-1,sign=v>y?1:-1
 const start=x+dir*a.w/2,end=u-dir*b.w/2
 if(Math.abs(v-y)<55&&Math.abs(u-x)>a.w/2+b.w/2){
  if(Math.abs(u-x)<265)return 'M'+start+' '+y+'L'+end+' '+v
  return 'M'+x+' '+(y+28)+'v13H'+u+'V'+(v+28)
 }
 if(b.kind==='vpc'||b.kind==='subnet'&&a.parent!==b){
  const side=x<u?-1:1
  const tx=b.kind==='vpc'?b.x+6:u+side*b.w/2
  const gutter=a.x+(side<0?-12:a.w+12)
  const approach=b.kind==='vpc'?tx:tx+side*12
  const turn=b.kind==='vpc'?v+40:b.y+b.h+8
  return 'M'+(x+side*a.w/2)+' '+y+'H'+gutter+'V'+turn+'H'+approach+(b.kind==='vpc'?'V'+(v+23):'V'+v+'H'+tx)
 }
 if(Math.abs(y-v)<130){
  return 'M'+x+' '+(y+28*sign)+'V'+((v+y)/2)+'H'+u+'V'+(v-28*sign)
 }
 const gutter=x+dir*(a.w/2+13)
 return 'M'+start+' '+y+'H'+gutter+'V'+(v-sign*42)+'H'+u+'V'+(v-sign*28)

}
const colors={cloud:'#60758f',region:'#299baf',vpc:'#9054ec',zone:'#2384de',subnet:'#2584c5',lane:'#8796ac',card:'#8391a6'}
export function color(b){return b.n?.kind==='public'?'#399729':colors[b.kind]}
export function renderGraph(plan,id,dark,focus){
 const {w,h,items,edges,mode}=plan
 const ink=dark?'#f1f5ff':'#142539',bg=dark?'#10141d':'#fff',card=dark?'#192230':'#fff',muted=dark?'#bacbe4':'#4b6077',active=dark?'#ffab42':'#e56c00'
 const text=(x,y,s,size=12,fill=ink,weight=600)=>`<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}">${xml(s)}</text>`
 const prefix=plan.combined?'combined-':mode==='design'?'studio-':''
 const smart=plan.preview||edges.every(e=>e.path)?()=>null:router(plan)
 const frames=[],labels=[],paths=[],hot=[]
 for(const b of items){
  const {x,y,w,h,kind,n,key}=b,c=color(b),picked=id===key
  const tag=n?'data-node="'+key+'" role="button" tabindex="0"':''
  const start=`<g ${tag} data-move="${xml(key)}"><title>${xml(b.title)}${n?' · '+n.type:''}</title>`
  const border=`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" stroke="${picked?active:kind==='card'?(dark?'#475774':'#bccadd'):c}" stroke-width="${picked?2.5:1.25}" fill="${kind==='card'?card:c}" fill-opacity="${kind==='card'?1:kind==='subnet'?.11:.035}" ${kind==='zone'||kind==='lane'?'stroke-dasharray="5 4"':''}/>`
  if(kind!=='card')frames.push(start+border+'</g>')
  let body=kind==='card'?border:''
  if(n){
   let title=mode==='design'?b.title:kind==='vpc'?'VPC · '+key:key,detail=kind==='card'?n.type.split('::').pop():[n.kind,n.cidr||n.type.split('::').pop()].filter(Boolean).join(' · ')
   if(n.source)title=n.logicalId,detail=n.stackNumber+' · '+detail
   body+=`<image href="${aws(n.type,n.kind)}" x="${x+11}" y="${y+11}" width="34" height="34"/>`+text(x+54,y+24,trim(title,kind==='vpc'?46:18),12.5)+text(x+54,y+41,trim(detail,kind==='card'?21:26),11,muted,450)
  }else body+=text(x+14,y+23,trim(b.title,kind==='zone'?30:55),12,kind==='zone'?(dark?'#70bbff':'#0964b8'):muted)
  labels.push(start+body+'</g>')
 }
 for(const edge of edges){
  const {from,to,title}=edge
  const on=from.key===id||to.key===id||plan.crossOnly&&from.n.source!==to.n.source
  if(!on&&focus)continue
  const c=on?active:'#8396af'
  ;(on?hot:paths).push(`<path d="${(edge.path??=smart(from,to)||route(from,to))}" fill="none" stroke="${c}" stroke-width="${on?2.2:1.4}" pointer-events="none" stroke-linejoin="round" opacity="${on?1:.45}" marker-end="url(#${prefix}${on?'hot':'tip'})"><title>${from.key} → ${to.key} · ${xml(title)}</title></path>`)
 }
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial,sans-serif"><rect width="100%" height="100%" fill="${bg}"/><defs>${['tip','hot'].map((k,i)=>'<marker id="'+prefix+k+'" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="'+(i?active:'#8396af')+'"/></marker>').join('')}</defs>${text(24,31,'AWS Cloud',16)}${text(127,31,mode==='design'?'Architecture design':mode==='overview'?'Resource overview':mode==='network'?'Network layout':'Dependency layout',12,muted)}${text(w-184,31,plan.crossOnly?'Cross-stack links':focus?'Selected links only':'Arrows point to dependencies',11,muted,450)}${frames.join('')}${paths.join('')}${labels.join('')}${hot.join('')}</svg>`
 return {svg,w,h}
}
