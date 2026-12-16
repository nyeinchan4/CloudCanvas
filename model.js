import {parseDocument,isMap} from 'yaml'
export function parse(src){
 if(src.length>1000000)throw Error('Choose a template under 1 MB.')
 let json=src.trimStart().startsWith('{')
 if(json)JSON.parse(src)
 const doc=parseDocument(src,{schema:'core',stringKeys:true})
 if(doc.errors.length)throw doc.errors[0]
 const root=doc.get('Resources',true)
 if(!isMap(root)||!root.items.length)throw Error('Add a non-empty Resources mapping.')
 if(root.items.length>300)throw Error('This version supports up to 300 resources.')
 const nodes=new Map()
 for(const {key,value} of root.items){
  const id=key.value,type=value?.get?.('Type')
  if(!/^[A-Za-z0-9]+$/.test(id)||typeof type!=='string'||!/^[A-Za-z0-9:._-]+$/.test(type))throw Error('Check logical ID and Type for '+id)
  const code=src.slice(key.range[0],value.range[1]).trimEnd().replace(/\n {2}/g,'\n')
  const properties=value.get('Properties',true)
  let props='{}'
  if(properties?.range){
   const [start,end]=properties.range
   const indent=start-src.lastIndexOf('\n',start-1)-1
   props=src.slice(start,end).trimEnd().replace(new RegExp('\\n {'+indent+'}','g'),'\n')
   if(json)props=JSON.stringify(JSON.parse(props),null,2)
  }
  nodes.set(id,{id,type,code,json,props,start:key.range[0],end:value.range[1],deps:new Set(),refs:new Set(),value})
 }
 nodes.document=doc
 const parameters=doc.get('Parameters',true)
 for(const n of nodes.values()){
  n.links=[];n.external=[]
  function visit(v,path=[],context=[]){
   if(!v)return
   const k=path.at(-1),op=v.tag?.replace(/^!/,'')||(typeof k==='string'?k.replace(/^Fn::/,''):'')
   const detail={path:path.join('.'),via:[...context,op].join(' → ')}
   function link(id){
    if(typeof id!=='string'||id.startsWith('AWS::'))return
    if(nodes.has(id)){
     n.links.push({id,...detail});n.deps.add(id);nodes.get(id).refs.add(n.id)
    }else n.external.push({id,...detail,kind:parameters?.has?.(id)?'Parameter':'Unresolved'})
   }
   if(op==='Ref')link(v.value)
   if(op==='DependsOn'&&path.length===1)for(const i of v.items||[v])link(i.value)
   if(op==='GetAtt')link((v.items?.[0]?.value??v.value)?.split?.('.')[0])
   if(op==='Sub'){
    const s=v.items?.[0]?.value??v.value
    if(typeof s==='string')for(const m of s.matchAll(/\$\{([\w]+)(\.[^}]*)?\}/g))
     if(!v.items?.[1]?.has?.(m[1]+(m[2]||'')))link(m[1])
   }
   if(op==='ImportValue')n.external.push({id:String(v.value??src.slice(v.range[0],v.range[1]).trim()),...detail,kind:'Stack import'})
   const inner=['If','Join','Select','Split','Sub','ImportValue','FindInMap','Base64','GetAtt','Cidr'].includes(op)?[...context,op]:context
   if(isMap(v))for(const p of v.items)visit(p.value,[...path,p.key.value],inner)
   else v.items?.forEach((i,j)=>visit(i,[...path,j],inner))
  }
  visit(n.value)
  if(n.type.startsWith('AWS::Serverless::')){
   const kind=n.type.split('::')[2]
   const defaults=doc.getIn(['Globals',kind],true)
   if(isMap(defaults))for(const p of defaults.items){
    if(!n.value.get('Properties',true)?.has?.(p.key.value)||p.value?.items)visit(p.value,['Globals',kind,p.key.value])
   }
  }
 }
 groupNetwork(nodes)
 return nodes
}
export function groupNetwork(nodes){
 const all=[...nodes.values()]
 const matches=(n,pattern)=>[...new Set(n.links.filter(l=>pattern.test(l.path)).map(l=>nodes.get(l.id)))]
 const unique=items=>new Set(items).size===1?items[0]:undefined
 const is=(n,t)=>n.type==='AWS::EC2::'+t
 for(const n of all){
  const p=n.value.get('Properties',true)
  const field=k=>p?.get?.(k,true)
  const str=k=>{let v=field(k);return !v?.tag&&typeof v?.value==='string'?v.value:''}
  n.cidr=str('CidrBlock')
  if(is(n,'VPC'))n.vpc=n.id
  if(is(n,'Subnet')){
   n.subnet=n.id
   const z=field('AvailabilityZone')||field('AvailabilityZoneId')
   const pick=z?.get?.('Fn::Select',true)??(z?.tag==='!Select'?z:null)
   const ref=z?.tag==='!Ref'?z.value:z?.get?.('Ref')
   n.zone=str('AvailabilityZone')||str('AvailabilityZoneId')||(pick?'AZ index '+(pick.items?.[0]?.value??'?'):ref?'AZ parameter · '+ref:'AZ unspecified')
   n.kind=/private/i.test(n.id)?'private':/public/i.test(n.id)?'public':'';n.hint=!!n.kind
  }
  n.vpc??=unique(matches(n,/\.VpcId(\.|$)/).filter(t=>is(t,'VPC')).map(t=>t.id))
 }
 // Infer placement only through network-bearing properties. Multiple subnets share the VPC lane.
 for(let pass=0;pass<all.length;pass++){
  let changed=false
  for(const n of all){
   if(is(n,'VPC')||is(n,'Subnet'))continue
   const peers=matches(n,/\.(SubnetIds?|Subnets|VPCZoneIdentifier|DBSubnetGroupName|DBClusterIdentifier|LoadBalancerArn|NetworkInterfaceId|RouteTableId|GroupId|InstanceId|NatGatewayId|VpcSecurityGroupIds|SecurityGroupIds|SecurityGroups)(\.|$)/i)
   if(is(n,'InternetGateway'))for(const id of n.refs)if(is(nodes.get(id),'VPCGatewayAttachment'))peers.push(nodes.get(id))
   const subnets=peers.filter(t=>is(t,'Subnet'))
   const vpc=unique(peers.map(t=>t.vpc).filter(Boolean))
   if(vpc&&!n.vpc){n.vpc=vpc;changed=true}
   if(subnets.length===1&&!n.subnet&&n.vpc===subnets[0].vpc){n.subnet=subnets[0].id;changed=true}
  }
  if(!changed)break
 }
 for(const n of all.filter(t=>is(t,'SubnetRouteTableAssociation'))){
  const s=nodes.get(n.subnet),rt=matches(n,/\.RouteTableId/)[0]
  if(!s||!rt)continue
  for(const id of rt.refs){
   const route=nodes.get(id)
   if(!is(route,'Route'))continue
   if(matches(route,/\.GatewayId/).some(t=>is(t,'InternetGateway'))){s.kind='public';s.hint=false}
   else if(matches(route,/\.NatGatewayId/).length&&(s.kind!=='public'||s.hint)){s.kind='private';s.hint=false}
  }
 }
}
