import {groupNetwork} from './model.js'

// Keep CloudFormation logical IDs local to their source template.
const key=(s,id)=>'S'+(s.i+1)+'_'+id
function outputTargets(stack,output){
 const found=new Set()
 function visit(value){
  if(!value||typeof value!=='object')return
  const attr=value['Fn::GetAtt']
  const id=value.Ref??(Array.isArray(attr)?attr[0]:attr?.split?.('.')[0])
  if(stack.nodes.has(id))found.add(id)
  const sub=value['Fn::Sub']
  const [pattern,vars]=Array.isArray(sub)?sub:[sub]
  if(typeof pattern==='string')for(const [,name] of pattern.matchAll(/\$\{([\w.]+)\}/g)){
   const resource=name.split('.')[0]
   if(!Object.hasOwn(vars||{},name)&&stack.nodes.has(resource))found.add(resource)
  }
  Object.values(value).forEach(visit)
 }
 visit(stack.doc.Outputs?.[output]?.Value)
 return found
}
export function combine(map){
 const nodes=new Map(),links=[],unmapped=[]
 for(const s of map.stacks){
  if(s.error)continue
  for(const n of s.nodes.values()){
   const id=key(s,n.id)
   nodes.set(id,{...n,id,logicalId:n.id,source:(s.i+1)+' · '+(s.file.path||s.file.name),stackNumber:s.i+1,file:s.file,
    vpc:undefined,subnet:undefined,refs:new Set(),deps:new Set([...n.deps].map(d=>key(s,d))),
    links:n.links.map(l=>({...l,id:key(s,l.id)}))})
  }
 }
 for(const e of map.edges){
  if(e.kind!=='Import'||!e.id)continue
  const from=nodes.get(key(e.from,e.id)),targets=outputTargets(e.to,e.detail)
  if(!from||!targets.size){unmapped.push(e);continue}
  for(const target of targets){
   const id=key(e.to,target)
   from.deps.add(id)
   from.links.push({id,path:e.path,via:'ImportValue · '+e.label})
   links.push({from:from.id,to:id,label:e.label})
  }
 }
 for(const n of nodes.values())for(const id of n.deps)nodes.get(id).refs.add(n.id)
 groupNetwork(nodes)
 return {nodes,links,unmapped}
}
