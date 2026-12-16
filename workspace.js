// Store geometry only. Hash the workspace identity and IDs so no template text is persisted.
export function layoutKey(file,nodes,root=''){
 const text=JSON.stringify([root,file.path||file.name,...[...nodes.values()].map(n=>[n.id,n.type])])
 let a=2166136261,b=5381
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c}
 return 'cc.layout.3.'+(a>>>0).toString(36)+'-'+(b>>>0).toString(36)
}
function hash(s){
 let a=0
 for(const c of s)a=Math.imul(a,31)+c.charCodeAt(0)|0
 return 'k'+(a>>>0).toString(36)
}
export function persist(storage,key,positions,mode){
 const obj={mode}
 for(const m of ['architecture','network','dependencies']){
  obj[m]=Object.fromEntries(Object.entries(positions[m]||{}).map(([id,delta])=>[hash(id),delta]))
 }
 storage.setItem(key,JSON.stringify(obj))
}
export function restore(storage,key,keys){
 const obj=JSON.parse(storage.getItem(key)||'null')
 if(!obj)return null
 keys=[...keys]
 const positions={}
 for(const m of ['architecture','network','dependencies']){
  positions[m]=Object.create(null)
  for(const id of keys){
   const v=obj[m]?.[hash(id)]
   if(Array.isArray(v)&&v.length===2&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<1e6))positions[m][id]=v
  }
 }
 return {positions,mode:['network','dependencies','architecture'].includes(obj.mode)?obj.mode:null}
}
export function historyStep(file,state,dir){
 const past=file.past??=[],future=file.future??=[]
 if(!dir){past.push(state);if(past.length>40)past.shift();future.length=0;return}
 const source=dir<0?past:future
 if(!source.length)return
 ;(dir<0?future:past).push(state)
 return source.pop()
}
export function resourceAt(nodes,cursor){
 return [...nodes.values()].find(n=>cursor>=n.start&&cursor<=n.end)?.id
}
