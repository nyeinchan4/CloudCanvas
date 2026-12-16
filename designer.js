import {parseDocument,stringify,isAlias,visit} from 'yaml'
import {plain,cycles} from './intelligence.js'
import {parse} from './model.js'
import {layout,renderGraph,xml} from './network.js'
import {overlaps} from './geometry.js'
import schema from './schema.json' with {type:'json'}

export const catalog=Object.keys(schema).filter(k=>k.startsWith('AWS::')).sort()
export const popular=['EC2::VPC','EC2::Subnet','EC2::Instance','EC2::SecurityGroup','ElasticLoadBalancingV2::LoadBalancer','AutoScaling::AutoScalingGroup','RDS::DBInstance','S3::Bucket','Lambda::Function','DynamoDB::Table','ECS::Cluster','ECS::Service','IAM::Role','SQS::Queue','SNS::Topic','ApiGateway::RestApi','CloudFront::Distribution','Serverless::Function'].map(t=>'AWS::'+t)
export function fields(type){return schema[type]||{}}
const own=(o,k)=>Object.hasOwn(o,k)
export function valueOf(text){
 const doc=parseDocument(text,{stringKeys:true})
 if(doc.errors.length)throw doc.errors[0]
 if(doc.warnings.some(w=>!w.message.includes('Unresolved tag')))throw doc.warnings[0]
 visit(doc,(_,n)=>{if(isAlias(n))throw Error('Expand YAML aliases before designing or comparing.')})
 return normalize(plain(doc.contents))
}
export function yaml(value){return stringify(value,{lineWidth:0,aliasDuplicateObjects:false}).trimEnd()+'\n'}
export function createDesign(src){
 const doc=src?valueOf(src):{AWSTemplateFormatVersion:'2010-09-09',Resources:{}}
 if(src)parse(src)
 const design={doc,coords:{},labels:{},notes:[]}
 const meta=doc.Metadata?.CloudCanvasDesigner
 if(meta?.version===1&&Array.isArray(meta.notes)){
  for(const [key,p] of Object.entries(meta.positions||{})){
   if(own(doc.Resources,key)&&Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<100000))design.coords[key]=p
  }
  for(const [k,v] of Object.entries(meta.labels||{}))if(own(doc.Resources,k)&&typeof v==='string')design.labels[k]=v
  design.notes=meta.notes.filter(n=>typeof n?.text==='string'&&[n.x,n.y].every(x=>Number.isFinite(x)&&x>=0&&x<100000)).map(({x,y,text})=>({x,y,text:text.slice(0,160)}))
  delete doc.Metadata.CloudCanvasDesigner
  if(!Object.keys(doc.Metadata).length)delete doc.Metadata
 }
 if(src){
  const auto=layout(parse(src),'dependencies')
  for(const b of auto.items)if(!own(design.coords,b.key))design.coords[b.key]=[b.x,b.y]
 }
 return design
}
export function generate(d,metadata=true){
 const doc=structuredClone(d.doc)
 if(!Object.keys(doc.Resources).length)throw Error('Add a resource first.')
 if(metadata){
  doc.Metadata??={}
  if(own(doc.Metadata,'CloudCanvasDesigner'))throw Error('Existing CloudCanvasDesigner metadata. Uncheck layout metadata to preserve it.')
  doc.Metadata.CloudCanvasDesigner={version:1,positions:d.coords,labels:d.labels,notes:d.notes}
 }
 const src=yaml(doc).replace(/^AWSTemplateFormatVersion: 2010-09-09$/m,"AWSTemplateFormatVersion: '2010-09-09'")
 parse(src);return src
}
export function suggestedID(d,type){
 const stem=type.split('::').at(-1).replace(/[^A-Za-z0-9]/g,'')
 let id=stem,i=2
 while(own(d.doc.Resources,id)||own(d.doc.Parameters||{},id))id=stem+(i++)
 return id
}
function card(d,key){
 const [x,y]=d.coords[key]
 return {x,y,w:184,h:56}
}
export function move(d,id,x,y){
 const occupied=Object.keys(d.coords).filter(k=>k!==id).map(k=>card(d,k))
 const candidate={x:Math.max(12,Math.round(x)),y:Math.max(48,Math.round(y)),w:184,h:56}
 while(occupied.some(b=>overlaps(candidate,b,10)))candidate.y+=86
 d.coords[id]=[candidate.x,candidate.y]
}
export function addResource(d,id,type,props={},point){
 if(!/^[A-Za-z][A-Za-z0-9]{0,254}$/.test(id)||own(d.doc.Resources,id)||own(d.doc.Parameters||{},id)||id==='constructor')throw Error('Use a unique alphanumeric logical ID starting with a letter.')
 if(!catalog.includes(type))throw Error('Select an AWS resource type.')
 const n=Object.keys(d.doc.Resources).length
 if(n>=300)throw Error('The canvas supports up to 300 resources.')
 d.doc.Resources[id]={Type:type,...(Object.keys(props).length?{Properties:props}:{})}
 move(d,id,...(point||[30+n%3*224,72+Math.floor(n/3)*112]))
 if(type.startsWith('AWS::Serverless::')){
  const sam='AWS::Serverless-2016-10-31',t=d.doc.Transform
  if(!t)d.doc.Transform=sam
  else if(![t].flat().includes(sam))d.doc.Transform=[...([t].flat()),sam]
 }
}
export function connect(d,from,to,property=''){
 const r=d.doc.Resources[from]
 if(!r||!own(d.doc.Resources,to)||from===to)throw Error('Select two different resources.')
 const original=structuredClone(r)
 if(!property){
  const deps=[r.DependsOn||[]].flat()
  if(deps.includes(to))throw Error('This dependency already exists.')
  r.DependsOn=[...deps,to]
 }else{
  r.Properties??={}
  const format=fields(r.Type)[property]?.replace(/^!/,'')
  if(!format)throw Error('Select a valid property.')
  const ref={Ref:to}
  if(format.startsWith('[')){
   if(own(r.Properties,property)&&!Array.isArray(r.Properties[property]))throw Error('This list is already defined by an expression.')
   const list=r.Properties[property]??=[]
   if(list.some(i=>i?.Ref===to))throw Error('Reference already exists.')
   list.push(ref)
  }else{
   if(own(r.Properties,property))throw Error('Remove the existing property before replacing it.')
   r.Properties[property]=ref
  }
 }
 try{
  const ns=parse(yaml(d.doc))
  if(cycles(new Map([...ns].map(([k,n])=>[k,n.deps]))).some(c=>c.includes(from)))throw Error('This connection would create a circular dependency.')
 }catch(e){d.doc.Resources[from]=original;throw e}
}
export function disconnect(d,id,target){
 const r=d.doc.Resources[id],deps=[r.DependsOn||[]].flat().filter(k=>k!==target)
 if(deps.length)r.DependsOn=deps
 else delete r.DependsOn
}
export function removeResource(d,id){
 const n=parse(yaml(d.doc)).get(id)
 if(n.refs.size)throw Error('Remove references from '+[...n.refs].join(', ')+' first.')
 const outside={...d.doc};delete outside.Resources
 function linked(value){
  if(!value||typeof value!=='object')return false
  if(value.Ref===id||value['Fn::GetAtt']?.[0]===id)return true
  const sub=value['Fn::Sub'],text=Array.isArray(sub)?sub[0]:sub
  if(typeof text==='string'&&(text.includes('${'+id+'}')||text.includes('${'+id+'.')))return true
  return Object.values(value).some(linked)
 }
 if(linked(outside))throw Error('Other template sections still reference '+id+'. Edit them in the live editor first.')
 delete d.doc.Resources[id];delete d.coords[id];delete d.labels[id]
}
export function designGraph(d,selected,dark,preview=false){
 const nodes=Object.keys(d.doc.Resources).length?parse(yaml(d.doc)):new Map()
 const items=[...nodes.values()].map(n=>({...card(d,n.id),key:n.id,kind:'card',title:d.labels[n.id]||n.id,n}))
 const lookup=new Map(items.map(b=>[b.key,b]))
 const edges=items.flatMap(b=>[...b.n.deps].map(t=>({from:b,to:lookup.get(t),title:[...new Set(b.n.links.filter(l=>l.id===t).map(l=>l.via))].join(', ')})))
 const w=Math.max(720,...items.map(b=>b.x+216),...d.notes.map(n=>n.x+218))
 const h=Math.max(530,...items.map(b=>b.y+100),...d.notes.map(n=>n.y+175))
 const plan={items,edges,w,h,mode:'design',preview}
 const output=renderGraph(plan,selected,dark,false)
 let notes=''
 d.notes.forEach(({x,y,text},i)=>{
  const lines=text.match(/.{1,28}(?:\s|$)|.{1,28}/gu)||[]
  notes+='<g data-note="'+i+'" transform="translate('+x+' '+y+')"><rect width="198" height="'+(24+lines.length*15)+'" rx="6" fill="'+(dark?'#46351a':'#fff4cb')+'" stroke="'+(selected==='@'+i?'#ef7700':'#dcad44')+'"/>'+lines.map((line,j)=>'<text x="10" y="'+(20+15*j)+'" font-size="12" fill="'+(dark?'#ffedbc':'#674607')+'">'+xml(line)+'</text>').join('')+'</g>'
 })
 output.svg=output.svg.replace('</svg>',notes+'</svg>')
 return {...output,plan,nodes}
}
const isObject=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
function changes(a,b,path='',result=[]){
 if(isObject(a)&&isObject(b)){
  for(const key of new Set([...Object.keys(a),...Object.keys(b)]))changes(own(a,key)?a[key]:undefined,own(b,key)?b[key]:undefined,path?path+'.'+key:key,result)
 }else if(Array.isArray(a)&&Array.isArray(b)){
  for(let i=0;i<Math.max(a.length,b.length);i++)changes(a[i],b[i],path+'['+i+']',result)
 }else if(a!==b)result.push({path,before:a,after:b})
 return result
}
export function compare(before,after){
 const [a,b]=[before,after].map(src=>{
  parse(src)
  const doc=valueOf(src)
  if(doc.Metadata?.CloudCanvasDesigner?.version===1){delete doc.Metadata.CloudCanvasDesigner;if(!Object.keys(doc.Metadata).length)delete doc.Metadata}
  return doc
 })
 const resources=[]
 for(const id of new Set([...Object.keys(a.Resources),...Object.keys(b.Resources)])){
  const old=own(a.Resources,id)?a.Resources[id]:undefined,next=own(b.Resources,id)?b.Resources[id]:undefined
  const fields=changes(old,next)
  if(fields.length)resources.push({id,type:(next||old).Type,status:!old?'Added':!next?'Deleted':'Modified',fields})
 }
 delete a.Resources;delete b.Resources
 return {resources,sections:changes(a,b)}
}
function normalize(v){
 if(Array.isArray(v))return v.map(normalize)
 if(!isObject(v))return v
 if(typeof v['Fn::GetAtt']==='string'){
  const s=v['Fn::GetAtt'],at=s.indexOf('.')
  if(at>0)v['Fn::GetAtt']=[s.slice(0,at),s.slice(at+1)]
 }
 return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,normalize(x)]))
}
