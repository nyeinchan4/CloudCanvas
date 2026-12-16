import {isMap,isSeq} from 'yaml'
import spec from './schema.json' with {type:'json'}
import {parse} from './model.js'
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const entries=x=>obj(x)?Object.entries(x):[]
const has=(o,k)=>obj(o)&&Object.hasOwn(o,k)
const intrinsic=x=>obj(x)&&Object.keys(x).some(k=>k==='Ref'||k.startsWith('Fn::'))
const arr=x=>Array.isArray(x)?x:x==null?[]:[x]
export function plain(v){
 if(!v)return null
 const value=isMap(v)?Object.fromEntries(v.items.map(p=>[p.key.value,plain(p.value)])):isSeq(v)?v.items.map(plain):v.value
 if(!v.tag?.startsWith('!'))return value
 const tag=v.tag.slice(1)
 return {[['Ref','Condition'].includes(tag)?tag:'Fn::'+tag]:value}
}
function collect(v,fn,path=[]){
 if(!v||typeof v!=='object')return
 for(const [k,x] of Object.entries(v)){fn(k,x,path);collect(x,fn,[...path,k])}
}
function resolve(x,doc){
 if(typeof x==='string')return x
 if(x?.Ref)return doc.Parameters?.[x.Ref]?.Default
 const sub=x?.['Fn::Sub']
 if(sub){
  const [pattern,vars]=arr(sub)
  if(typeof pattern==='string')return pattern.replace(/\$\{([^}]+)\}/g,(m,k)=>resolve(vars?.[k]??{Ref:k},doc)??m)
 }
 const join=x?.['Fn::Join']
 if(Array.isArray(join)&&Array.isArray(join[1])){
  const parts=join[1].map(t=>resolve(t,doc))
  if(parts.every(t=>typeof t==='string'))return parts.join(join[0])
 }
}
function merge(a,b){
 if(Array.isArray(a)&&Array.isArray(b))return [...a,...b]
 if(!obj(a)||!obj(b)||intrinsic(a)||intrinsic(b))return b
 return Object.fromEntries([...Object.entries(a),...Object.entries(b).map(([k,v])=>[k,merge(a[k],v)])])
}
export function cycles(graph){
 const state=new Map(),path=[],result=[]
 function visit(key){
  if(state.get(key)===1){result.push([...path.slice(path.indexOf(key)),key]);return}
  if(state.has(key)||!graph.has(key))return
  state.set(key,1);path.push(key)
  for(const next of graph.get(key))visit(next)
  path.pop();state.set(key,2)
 }
 for(const k of graph.keys())visit(k)
 return result
}
function validate(v,t,path,issue){
 if(intrinsic(v)||!t||t==='any'||t==='json')return
 const fail=kind=>issue(path+' expects '+kind+'.')
 if(t.startsWith('[')){
  if(!Array.isArray(v))return fail('a list')
  v.forEach((x,i)=>validate(x,t.slice(1),path+'['+i+']',issue))
 }else if(t.startsWith('{')){
  if(!obj(v))return fail('a mapping')
  for(const [k,x] of entries(v))validate(x,t.slice(1),path+'.'+k,issue)
 }else if(t[0]==='@'||t.startsWith('AWS::')){
  if(!obj(v))return fail('a property mapping')
  const rules=spec[t]
  if(!rules||!Object.keys(rules).length)return
  for(const [k,format] of entries(rules))if(format[0]==='!'&&!has(v,k))issue(path+'.'+k+' is required.')
  for(const [k,x] of entries(v)){
   if(!has(rules,k))issue(path+'.'+k+' is absent from the bundled specification. Check spelling or schema version.','Review')
   else validate(x,rules[k].replace(/^!/,''),path+'.'+k,issue)
  }
 }else if(t==='number'||t==='integer'){
  if(!['string','number'].includes(typeof v)||String(v).trim()===''||!Number.isFinite(+v)||t==='integer'&&!Number.isInteger(+v))fail(t==='number'?'a number':'an integer')
 }else if(t==='boolean'&&!/^(true|false)$/i.test(String(v)))fail('a boolean')
 else if(t==='string'&&(v==null||typeof v==='object'))fail('a scalar')
}
function security(type,p,flag){
 const yes=x=>x===true||x==='true',no=x=>x===false||x==='false'
 if(type==='AWS::S3::Bucket'){
  if(['PublicRead','PublicReadWrite','AuthenticatedRead'].includes(p.AccessControl)||Object.values(p.PublicAccessBlockConfiguration||{}).some(no))flag('Review public bucket settings. Prefer private access and enable all four Block Public Access options.')
 }
 if(type.startsWith('AWS::RDS::')){
  if(yes(p.PubliclyAccessible))flag('Public database access requested. Prefer private connectivity.')
  if(no(p.StorageEncrypted))flag('Database encryption is disabled. Enable storage encryption.')
  if(typeof p.MasterUserPassword==='string'&&!p.MasterUserPassword.startsWith('{{resolve:'))flag('Literal database password. Replace with a managed secret and rotate any exposed value.')
 }
 if(type==='AWS::EC2::SecurityGroup'||type==='AWS::EC2::SecurityGroupIngress'){
  for(const r of arr(type.endsWith('Ingress')?p:p.SecurityGroupIngress)){
   if(r?.CidrIp!=='0.0.0.0/0'&&r?.CidrIpv6!=='::/0')continue
   const admin=String(r.IpProtocol)==='-1'||[22,3389].some(port=>port>=+r.FromPort&&port<=+r.ToPort)
   flag(admin?'Unrestricted ingress includes administrative ports. Restrict sources to approved networks.':'Internet-wide ingress. Confirm this service should be public and narrow allowed ports.')
  }
 }
 if(type.startsWith('AWS::IAM::')||type==='AWS::S3::BucketPolicy'||type==='AWS::Serverless::Function'){
  collect(p,(k,v)=>{if(k==='Statement')for(const s of arr(v)){
   if(s?.Effect!=='Allow')continue
   if(arr(s.Action).includes('*')&&arr(s.Resource).includes('*'))flag('Wildcard actions on all resources. Scope the policy to required actions and resources.')
   if(s.Principal==='*'||s.Principal?.AWS==='*')flag('Wildcard principal. Review policy conditions and restrict trusted principals.')
  }})
 }
}
const supported=['Parameters','Conditions','Mappings','Outputs','Globals']
export function analyze(nodes){
 const doc=plain(nodes.document.contents),findings=[],imports=[],exports=[],nested=[],sam=[],sections={}
 const add=(level,message,id='',section='')=>findings.push({level,message,id,section})
 for(const key of supported){
  if(has(doc,key)&&!obj(doc[key]))add('Error',key+' must be a mapping.')
  sections[key]=entries(doc[key])
 }
 const transforms=arr(doc.Transform)
 const isSAM=transforms.includes('AWS::Serverless-2016-10-31')
 const known=new Set([...nodes.keys(),...Object.keys(doc.Parameters||{})])
 const graph=new Map([...nodes].map(([id,n])=>[id,new Set(n.deps)]))
 const conditionGraph=new Map(sections.Conditions.map(([k])=>[k,new Set()]))
 function refs(value,id,section=''){
  const missing=name=>{
   if(typeof name==='string'&&!known.has(name)&&!name.startsWith('AWS::'))add('Error','Missing reference to '+name+'.',id,section)
  }
  collect(value,(op,x,path)=>{
   if(op==='Fn::ImportValue'){
    const name=resolve(x,doc)
    imports.push({name:typeof name==='string'?name:JSON.stringify(x),id,section,path:path.join('.'),resolved:typeof name==='string'&&!name.includes('${')})
   }
   if(op==='Fn::FindInMap'&&typeof x?.[0]==='string'&&!has(doc.Mappings,x[0]))add('Error','Missing mapping '+x[0]+'.',id,section)
   if(op==='Fn::If'||op==='Condition'&&section.startsWith('Conditions.')){
    const key=op==='Condition'?x:x?.[0]
    if(typeof key==='string'){
     if(!conditionGraph.has(key))add('Error','Missing condition '+key+'.',id,section)
     conditionGraph.get(section.slice(11))?.add(key)
    }
   }
   if(!id){
    if(op==='Ref')missing(x)
    if(op==='Fn::GetAtt')missing(Array.isArray(x)?x[0]:x?.split?.('.')[0])
    if(op==='Fn::Sub'){
     const [str,vars]=arr(x)
     if(typeof str==='string')for(const m of str.matchAll(/\$\{([\w]+)(\.[^}]*)?\}/g))if(!has(vars,m[1]+(m[2]||'')))missing(m[1])
    }
   }
  })
 }
 for(const [name,p] of sections.Parameters)if(!p?.Type)add('Error','Parameter needs a Type.','','Parameters.'+name)
 for(const [name,v] of sections.Conditions)refs(v,'','Conditions.'+name)
 for(const [name,v] of sections.Outputs){
  const section='Outputs.'+name
  if(!has(v,'Value'))add('Error','Output needs a Value.','',section)
  if(v?.Condition&&!conditionGraph.has(v.Condition))add('Error','Missing condition '+v.Condition+'.','',section)
  refs(v,'',section)
  if(v?.Export?.Name!=null)exports.push({name:resolve(v.Export.Name,doc),output:name})
 }
 for(const n of nodes.values()){
  const {id,type}=n,r=doc.Resources[id],kind=type.split('::')[2],issue=(msg,level='Error')=>add(level,msg,id)
  let props=r.Properties??{}
  if(has(r,'Properties')&&!obj(r.Properties))issue('Properties must be a mapping.')
  if(type.startsWith('AWS::Serverless::')){
   if(!isSAM)issue('Add the AWS::Serverless-2016-10-31 transform.')
   const defaults=doc.Globals?.[kind]||{}
   props=merge(defaults,props)
   sam.push({id,kind,props,events:entries(props?.Events)})
   if(kind==='Function'&&obj(props)){
    if((props.PackageType??'Zip')==='Zip'){
     if(!props.Handler||!props.Runtime)issue('ZIP functions need Handler and Runtime locally or in Globals.')
     if(!props.CodeUri&&!props.InlineCode&&!r.Metadata?.BuildMethod)issue('Check CodeUri, InlineCode or build metadata.','Review')
    }
    if(props.CodeUri&&props.InlineCode)issue('Use either CodeUri or InlineCode.')
   }
  }
  if(has(spec,type))validate(props,type,'Properties',issue)
  else if(!type.startsWith('Custom::'))issue('Type '+type+' has no local property schema.','Review')
  if(r.Condition&&!conditionGraph.has(r.Condition))issue('Missing condition '+r.Condition+'.')
  for(const link of n.external)if(link.kind==='Unresolved'||link.kind==='Parameter'&&link.via==='DependsOn')issue('Missing reference to '+link.id+' in '+link.path+'.')
  refs(r,id)
  if(type==='AWS::CloudFormation::Stack'||type==='AWS::Serverless::Application'){
   const url=props.TemplateURL??props.Location
   nested.push({id,url:resolve(url,doc)??JSON.stringify(url??'')})
  }
  security(type,props,msg=>add('Security',msg,id))
 }
 for(const chain of cycles(graph))add('Error','Circular dependency · '+chain.join(' → '),chain[0])
 for(const chain of cycles(conditionGraph))add('Error','Circular condition · '+chain.join(' → '),'','Conditions.'+chain[0])
 return {doc,findings,sections,exports,imports,nested,sam,isSAM}
}
export function stackMap(files){
 const stacks=files.map((file,i)=>{
  try{
   const nodes=parse(file.src)
   return {file,i,nodes,...analyze(nodes)}
  }catch(err){return {file,i,error:err.message,imports:[],exports:[],nested:[]}}
 })
 const edges=[],issues=[],graph=new Map(stacks.map(s=>[s.i,new Set()]))
 // Evaluate stack-name substitutions using an explicit local alias or a filename convention.
 const wanted=new Set(stacks.flatMap(s=>s.imports.filter(i=>i.resolved).map(i=>i.name)))
 for(const s of stacks){
  const stem=s.file.name.replace(/\.(ya?ml|json)$/i,'')
  const expand=(name,alias)=>name?.replaceAll?.('${AWS::StackName}',()=>alias)
  const candidates=[stem,stem+'-stack'].filter(alias=>s.exports.some(e=>typeof e.name==='string'&&e.name.includes('${AWS::StackName}')&&wanted.has(expand(e.name,alias))))
  s.alias=s.file.stackName||(candidates.length===1?candidates[0]:stem)
  for(const e of s.exports)e.name=expand(e.name,s.alias)
 }
 function connect(from,targets,kind,label,id,detail,path){
  if(targets.length!==1){
   issues.push({from,kind,label,id,message:targets.length?'Ambiguous match':'No matching local stack'})
   return
  }
  const to=targets[0]
  if(from===to){issues.push({from,kind,label,id,message:'Self-reference'});return}
  graph.get(from.i).add(to.i);edges.push({from,to,kind,label,id,detail,path})
 }
 const filename=s=>s.file.path||s.file.name
 for(const stack of stacks){
  for(const item of stack.nested){
   const name=String(item.url).split(/[?#]/)[0].replace(/^\.\//,'')
   const base=name.split('/').pop()
   const dir=filename(stack).split('/').slice(0,-1)
   for(const part of name.split('/'))if(part==='..')dir.pop();else if(part!=='.')dir.push(part)
   const direct=stacks.filter(s=>filename(s)===dir.join('/'))
   const targets=direct.length?direct:stacks.filter(s=>base&&filename(s).split('/').pop()===base)
   connect(stack,targets,'Nested',item.id,item.id,name)
   if(targets.length===1&&!targets[0].error){
    collect(stack.doc.Resources,(op,x)=>{
     if(op!=='Fn::GetAtt')return
     const parts=Array.isArray(x)?[x[0],...String(x[1]).split('.')]:String(x).split('.')
     if(parts[0]===item.id&&parts[1]==='Outputs'&&!has(targets[0].doc.Outputs,parts[2]))issues.push({from:stack,kind:'Nested',label:parts[2],id:item.id,message:'Missing child output'})
    })
   }
  }
  for(const item of stack.imports){
   const matches=item.resolved?stacks.flatMap(s=>s.exports.filter(e=>e.name===item.name).map(()=>s)):[]
   connect(stack,matches,'Import',item.name,item.id,matches[0]?.exports.find(e=>e.name===item.name)?.output,item.path)
  }
 }
 for(const path of cycles(graph))issues.push({from:stacks[path[0]],kind:'Cycle',label:path.map(i=>filename(stacks[i])).join(' → '),message:'Circular stack dependency'})
 return {stacks,edges,issues}
}
export function relatedFiles(files,current,entries){
 return files.filter(file=>{
  if(file===current)return true
  if(current.path)return !!file.path&&entries.some(e=>e.path===file.path)
  return !!current.batch&&file.batch===current.batch
 })
}
