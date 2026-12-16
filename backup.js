import {boardKeys} from './collections.js'

export async function buildBackup(db,catalog){
 const keys=boardKeys(catalog)
 const tx=db.transaction('scenes','readonly'),table=tx.objectStore('scenes')
 const [latest,...records]=await Promise.all(['collections',...keys].map(key=>new Promise((resolve,reject)=>{
  const req=table.get(key)
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })))
 if((latest?.revision??0)!==catalog.revision)throw Error('Collections changed in another tab. Reload before backing up.')
 const scenes=Object.fromEntries(keys.map((id,i)=>[id,records[i]??{elements:[],files:{}}]))
 return encodeBackup({format:'cloudcanvas',version:1,created:new Date().toISOString(),catalog,scenes})
}
export async function encodeBackup(data){
 const json=new Blob([JSON.stringify(data)])
 const body=await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob()
 return {name:'CloudCanvas-'+data.created.replace(/[:.]/g,'-')+'.cloudcanvas.gz',body}
}
export async function readBackup(blob){
 let data
 try{
  const stream=blob.stream().pipeThrough(new DecompressionStream('gzip'))
  data=await new Response(stream).json()
 }catch{throw Error('Select a valid .cloudcanvas.gz backup.')}
 if(data?.format!=='cloudcanvas'||data.version!==1||!Array.isArray(data.catalog?.folders)||!data.catalog.folders.length)throw Error('Unsupported CloudCanvas backup.')
 for(const f of data.catalog.folders){
  if(!f||typeof f.name!=='string'||typeof f.icon!=='string'||!Array.isArray(f.boards)||!f.boards.length)throw Error('Invalid collection in backup.')
  for(const board of f.boards){
   const scene=data.scenes?.[board?.id]
   if(typeof board?.name!=='string'||!Array.isArray(scene?.elements)||!scene.files||typeof scene.files!=='object')throw Error('Incomplete board in backup.')
  }
 }
 return data
}
export function restoredCatalog(current,data){
 const next=structuredClone(current),copies=[]
 const names=new Set(next.folders.map(f=>f.name.toLowerCase()))
 for(const f of data.catalog.folders){
  let name=f.name,i=1
  while(names.has(name.toLowerCase()))name=f.name+' (restored '+(i++)+')'
  names.add(name.toLowerCase())
  const boards=f.boards.map(b=>{
   const id='board-'+crypto.randomUUID()
   copies.push([id,data.scenes[b.id]])
   return {id,name:b.name}
  })
  next.folders.push({id:crypto.randomUUID(),name,icon:f.icon,boards})
 }
 next.revision++
 return {next,copies}
}
