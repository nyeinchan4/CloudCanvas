const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
export const secret=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const stream=(bytes,transform)=>new Blob([bytes]).stream().pipeThrough(transform)
export async function room(token){
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid invitation')
 const bytes=Uint8Array.from(token.match(/../g),s=>parseInt(s,16))
 const proof=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
 const id=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof))))
 const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
 async function send(method,version,body){
  const r=await fetch('/api/rooms/'+id,{method,cache:'no-store',headers:{'X-Room-Key':proof,...(version?{'X-Version':version}:{})},body,signal:AbortSignal.timeout(15000)})
  if(r.status===404)throw Error('Session ended or link invalid')
  if(r.status===413)throw Error('Session exceeds 8 MB compressed')
  if(!r.ok&&r.status!==409)throw Error('Connection interrupted')
  return r
 }
 return {
  async write(scene,version='new'){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const zipped=await new Response(stream(JSON.stringify(scene),new CompressionStream('gzip'))).arrayBuffer()
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,zipped)
   const r=await send('PUT',version,new Blob([iv,cipher]))
   if(r.status===409)return null
   const tag=r.headers.get('X-Version')
   if(!tag)throw Error('Session unavailable')
   return tag
  },
  async read(version){
   const response=await send('GET',version)
   if(response.status===204)return null
   const buf=await response.arrayBuffer()
   const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},key,buf.slice(12))
   const scene=await new Response(stream(plain,new DecompressionStream('gzip'))).json()
   return {...scene,version:response.headers.get('X-Version')}
  },
  end:()=>send('DELETE')
 }
}
export function snapshot(elements,files){
 const used={}
 for(const e of elements)if(!e.isDeleted&&e.fileId&&files[e.fileId])used[e.fileId]=files[e.fileId]
 return {elements,files:used}
}
export const fingerprint=elements=>JSON.stringify(elements.map(e=>[e.id,e.version,e.versionNonce,e.isDeleted,e.index]))
