import {place,router} from './geometry.js'
import {aws} from './aws.js'
import {xml} from './network.js'

const suffix=n=>n.type.split('::').at(-1)
const property=(n,k)=>{
 const v=n.value.get('Properties',true)?.get?.(k,true)
 return !v?.tag&&['string','number'].includes(typeof v?.value)?String(v.value):''
}
function tier(n){
 const type=n.type
 if(/::(LoadBalancer|RestApi|Api|Distribution|Accelerator|DomainName|GraphQLApi|HttpApi)$/.test(type))return 0
 if(/::(Service|Function|AutoScalingGroup|StateMachine|WebACLAssociation|Environment|TaskDefinition|ContainerGroup|Job|Workflow|AppRunnerService)$/.test(type)||/::(EC2::Instance|EKS::Cluster|ECS::Cluster)$/.test(type))return 1
 if(/::(DBInstance|DBCluster|FileSystem|Table|Bucket|Queue|Topic|CacheCluster|ReplicationGroup|Stream|Domain|DataStore|ServerlessCache)$/.test(type))return 2
 return -1
}
function describe(n,neighbors){
 const p=k=>property(n,k)
 const short=suffix(n)
 if(short==='LoadBalancer'){
  const listener=neighbors.find(x=>suffix(x)==='Listener')
  const protocol=listener?[property(listener,'Protocol'),property(listener,'Port')].filter(Boolean).join(' '):''
  return [{network:'Network LB',application:'Application LB'}[p('Type')]||'ELB',protocol].filter(Boolean).join(' · ')
 }
 if(short==='AutoScalingGroup')return 'Auto Scaling group'
 if(n.type.includes('ECS::Service'))return ['ECS',p('LaunchType')].filter(Boolean).join(' · ')
 if(n.type.includes('RDS::'))return 'RDS · '+(p('Engine')==='postgres'?'PostgreSQL':p('Engine')||short)
 return n.type.split('::').slice(1).join(' · ')||short
}
const name=n=>n.logicalId||n.id
const listBy=(list,key)=>{
 const groups=new Map()
 for(const n of list){
  const k=key(n)
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(n)
 }
 return groups
}
const ec2=(n,t)=>n.type==='AWS::EC2::'+t
const protocol=n=>[property(n,'Protocol'),property(n,'Port')].filter(Boolean).join(' ')

export function architecture(nodes,offsets={},preview=null){
 const all=[...nodes.values()],get=ids=>[...ids].map(id=>nodes.get(id)).filter(Boolean)
 const deps=n=>get(n.deps),refs=n=>get(n.refs)
 const services=all.filter(n=>{
  if(ec2(n,'NatGateway')||ec2(n,'InternetGateway')||n.type==='AWS::EFS::MountTarget')return true
  if(/::ECS::(Cluster|TaskDefinition)$/.test(n.type)&&refs(n).some(r=>r.type==='AWS::ECS::Service'))return false
  return tier(n)>=0
 })
 const subnets=all.filter(n=>ec2(n,'Subnet')),vpcs=all.filter(n=>ec2(n,'VPC'))
 if(!services.length&&!subnets.length&&!vpcs.length)services.push(...all)
 const items=[],edges=[],visible=new Map()
 function box(kind,title,x,y,w,h,parent,n,detail=''){
  const b={key:n?.id||'@arch'+items.length,kind,title,x,y,w,h,parent,n,detail}
  items.push(b)
  if(n)visible.set(n.id,b)
  return b
 }
 const zones=listBy(subnets,s=>s.vpc||'')
 const keys=[...new Set([...vpcs.map(v=>v.id),...zones.keys()])]
 const zoneCount=Math.min(4,Math.max(1,...keys.map(k=>listBy(zones.get(k)||[],s=>s.zone).size)))
 const width=Math.max(834,zoneCount*249+344)
 const cloud=box('cloud','AWS Cloud',12,12,width,0)
 const region=box('region','AWS Region · deployment target',28,56,width-32,0,cloud)
 const inside=region.w-32
 let y=100
 function card(n,x,y,parent){
  const networks=new Set(deps(n).flatMap(d=>d.type==='AWS::RDS::DBSubnetGroup'?deps(d):[d]).filter(s=>ec2(s,'Subnet')))
  const kinds=new Set([...networks].map(s=>s.kind))
  const scope=kinds.size===1&&[...kinds][0]?[...kinds][0]+' ':''
  const b=box('card',name(n),x,y,206,72,parent,n,describe(n,refs(n)))
  b.placement=[n.stackNumber?'File '+n.stackNumber:'',networks.size?networks.size+' '+scope+'subnet'+(networks.size>1?'s':''):''].filter(Boolean).join(' · ')
 }
 function grid(list,parent,top){
  const cols=Math.max(1,Math.floor((parent.w-12)/224))
  list.forEach((n,i)=>card(n,parent.x+(parent.w-cols*224)/2+9+i%cols*224,top+Math.floor(i/cols)*114,parent))
  return Math.ceil(list.length/cols)*114
 }
 for(const key of keys){
  const vpc=nodes.get(key),subs=zones.get(key)||[]
  const outer=box('vpc',vpc?'VPC · '+name(vpc):'External or unresolved VPC',44,y,inside,0,region,vpc,vpc?.cidr||'')
  const groups=[...listBy(subs,s=>s.zone)].sort(([a],[b])=>a.localeCompare(b))
  const shared=services.filter(n=>n.vpc===key&&!n.subnet).sort((a,b)=>tier(a)-tier(b))
  const side=groups.length&&shared.length?266:0
  let top=y+60
  const laneTop=top
  for(let start=0;start<groups.length;start+=4){
   const row=groups.slice(start,start+4)
   const step=(inside-side-16)/row.length
   const bands=row.map(([title,ss],i)=>({ss,b:box('zone',title,outer.x+16+i*step,top,step-16,0,outer)}))
   let level=top+38
   for(const kind of ['public','private','']){
    let end=level
    for(const {ss,b} of bands){
     let cursor=level
     for(const s of ss.filter(s=>s.kind===kind)){
      const members=services.filter(n=>n.subnet===s.id)
      const sub=box('subnet',name(s),b.x+8,cursor,b.w-16,0,b,s,[s.kind||'Unclassified',s.cidr].filter(Boolean).join(' · '))
      sub.h=members.length?54+grid(members,sub,cursor+60):84
      cursor+=sub.h+14
     }
     end=Math.max(end,cursor)
    }
    level=end
   }
   for(const {b} of bands)b.h=level-top
   top=level+16
  }
  if(shared.length){
   const lane=box('lane','Shared VPC services',side?outer.x+inside-side:outer.x+16,laneTop,side?side-16:inside-32,0,outer)
   lane.h=30+grid(shared,lane,laneTop+42)
   top=Math.max(top,laneTop+lane.h+16)
  }
  outer.h=Math.max(84,top-y)
  y+=outer.h+16
 }
 const rest=services.filter(n=>!visible.has(n.id)).sort((a,b)=>tier(a)-tier(b))
 if(rest.length){
  const lane=box('lane',keys.length?'Regional services & unresolved placement':'Application services',44,y,inside,0,region)
  lane.h=34+grid(rest,lane,y+44)
  y+=lane.h+16
 }
 region.h=y-region.y;cloud.h=y+6
 const cards=[...visible.values()],support=all.filter(n=>!visible.has(n.id))
 const linked=new Set()
 function link(a,b,via,title='',inferred=true){
  if(!visible.has(a.id)||!visible.has(b.id)||a===b||linked.has(a.id+'>'+b.id))return
  linked.add(a.id+'>'+b.id)
  edges.push({from:visible.get(a.id),to:visible.get(b.id),via,title,inferred})
 }
 // A matching ingress rule describes a permitted port, not observed traffic.
 function ingress(a,b){
  const targets=[b,...refs(b).filter(r=>r.type==='AWS::EFS::MountTarget')]
  const dest=new Set(targets.flatMap(deps).map(n=>n.id))
  const rules=all.filter(n=>ec2(n,'SecurityGroupIngress')&&
   n.links.some(l=>l.path.includes('.SourceSecurityGroupId')&&a.deps.has(l.id))&&
   n.links.some(l=>l.path.includes('.GroupId')&&dest.has(l.id)))
  if(rules.length!==1)return ''
  const r=rules[0],port=property(r,'FromPort')
  return port&&port===property(r,'ToPort')?property(r,'IpProtocol').toUpperCase()+' '+port:''
 }
 for(const n of services){
  for(const d of deps(n)){
   if(tier(d)>=0&&tier(n)>=0&&tier(n)!==tier(d)&&suffix(d)!=='TaskDefinition')link(n,d,'Template reference')
   if(d.type==='AWS::ECS::TaskDefinition')for(const target of deps(d)){
    if(tier(target)===2)link(n,target,'Via '+name(d),ingress(n,target))
   }
   if(n.type==='AWS::EFS::MountTarget'&&d.type==='AWS::EFS::FileSystem')link(n,d,'File system reference')
  }
  if(suffix(n)==='LoadBalancer')for(const listener of refs(n).filter(r=>suffix(r)==='Listener')){
   for(const group of deps(listener).filter(r=>suffix(r)==='TargetGroup')){
    for(const service of refs(group).filter(r=>tier(r)===1)){
     link(n,service,'Via '+name(listener)+' and '+name(group),protocol(group),false)
    }
   }
  }
 }
 // Trace only explicit default routes through the subnet's actual route table.
 const targets=(resource,field)=>get(resource.links.filter(l=>l.path.split('.').includes(field)).map(l=>l.id))
 for(const assoc of all.filter(n=>ec2(n,'SubnetRouteTableAssociation'))){
  for(const subnet of targets(assoc,'SubnetId'))for(const table of targets(assoc,'RouteTableId')){
   for(const r of refs(table).filter(r=>ec2(r,'Route')&&targets(r,'RouteTableId').includes(table))){
    const destination=property(r,'DestinationCidrBlock')||property(r,'DestinationIpv6CidrBlock')
    if(!['0.0.0.0/0','::/0'].includes(destination))continue
    for(const gateway of [...targets(r,'GatewayId'),...targets(r,'NatGatewayId')]){
     if(ec2(gateway,'InternetGateway')||ec2(gateway,'NatGateway'))link(subnet,gateway,destination+' via '+name(table),'',false)
    }
   }
  }
 }
 place(items,offsets,preview)
 const plan={mode:'architecture',w:width+24,h:y+62,items,cards,edges,support,visible}
 const route=edges.length&&router(plan)
 for(const edge of edges)edge.path=route(edge.from,edge.to)
 return plan
}

export function renderArchitecture(plan,selected,dark){
 const {w,h,items,edges,support}=plan
 const ink=dark?'#f1f5ff':'#17253b',muted=dark?'#bed0e3':'#465b74',bg=dark?'#101620':'#fafcff',panel=dark?'#1c2737':'#fff',accent=dark?'#ffb458':'#cc5900'
 const prefix=plan.combined?'multiArch':'arch'
 const text=(x,y,s,size=13,color=ink,weight=500)=>`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}">${xml(s)}</text>`
 const clip=(s,len)=>s.length>len?s.slice(0,len-1)+'…':s
 const frames=[],labels=[],paths=[],tags=[]
 for(const b of items){
  const {x,y,w,h,n,key,kind,title,detail}=b
  const active=selected===key,card=kind==='card'
  const color=active?accent:n?.kind==='public'?'#55a342':n?.kind==='private'?'#368ce0':({cloud:'#8396ad',region:'#278e9d',vpc:'#9865e9',zone:'#4888ce',subnet:'#8290a6',lane:'#8498b5',card:dark?'#495d77':'#c7d4e2'})[kind]
  const start=n?`<g data-node="${key}" data-move="${key}" role="button" tabindex="0" aria-label="${xml(title)}"><title>${xml([n.source,title,detail,b.placement].filter(Boolean).join(' · '))}</title>`:'<g>'
  const border=`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${card?panel:color}" fill-opacity="${card?1:kind==='subnet'?.10:.025}" stroke="${color}" stroke-width="${active?2.5:1.35}" ${['region','zone','lane'].includes(kind)?'stroke-dasharray="6 4"':''}/>`
  if(!card)frames.push(start+border+'</g>')
  let body=card?border:''
  if(n){
   const cy=y+(card?36:27)
   body+=`<image x="${x+10}" y="${cy-18}" width="36" height="36" href="${aws(n.type,n.kind)}"/>`
   body+=text(x+54,cy-(b.placement?12:4),clip(title,Math.floor((w-62)/8.3)),14,ink,700)
   body+=text(x+54,cy+(b.placement?6:13),clip(detail,Math.floor((w-60)/6.6)),12,muted)
   if(b.placement)body+=text(x+54,cy+23,clip(b.placement,26),11,muted)
  }else{
   body+=text(x+14,y+23,clip(title,Math.floor((w-24)/8)),kind==='cloud'?17:14,ink,700)
  }
  labels.push(start+body+'</g>')
 }
 for(const e of edges){
  const {from:a,to:b,via,title,inferred}=e,hot=[a,b].some(c=>c.key===selected)
  const path=e.path||'M'+[a.x+a.w/2,a.y+a.h]+'L'+[b.x+b.w/2,b.y]
  paths.push(`<path d="${path}" stroke="${hot?accent:muted}" stroke-width="1.9" fill="none" ${inferred?'stroke-dasharray="5 4"':''} marker-end="url(#${prefix}${hot?1:0})"><title>${xml(a.title+' → '+b.title+' · '+via+' '+title)}</title></path>`)
  if(!title)continue
  const points=path.slice(1).split('L').map(t=>t.split(',').map(Number))
  const segments=points.slice(1).map(([x,y],i)=>({x:(x+points[i][0])/2,y:(y+points[i][1])/2,len:Math.hypot(x-points[i][0],y-points[i][1])})).sort((a,b)=>b.len-a.len)
  const {x,y}=segments[0],tw=title.length*7+10
  tags.push(`<g pointer-events="none"><rect x="${x-tw/2}" y="${y-9}" width="${tw}" height="18" rx="5" fill="${panel}"/>${text(x-tw/2+5,y+4,title,11,hot?accent:ink,650)}</g>`)
 }
 const defs=[muted,accent].map((c,i)=>`<marker id="${prefix}${i}" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="${c}"/></marker>`).join('')
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial,sans-serif"><defs>${defs}</defs><rect width="100%" height="100%" fill="${bg}"/>`+
 frames.join('')+paths.join('')+labels.join('')+tags.join('')+
 text(24,h-16,'Solid · configured forwarding     Dashed · inferred reference or permitted port',12,muted)+
 text(w-258,h-16,support.length+' supporting resource'+(support.length===1?'':'s')+' in '+(plan.combined?'By file':'Network'),12,muted)+'</svg>'
 return {svg,w,h}
}
