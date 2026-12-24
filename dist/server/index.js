const headers={'Cache-Control':'private, no-store','Content-Type':'application/octet-stream'}
const hex=buf=>Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('')
const sha256=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))
const isHex64=s=>/^[a-f0-9]{64}$/.test(s||'')
const MIN_TTL=300,MAX_TTL=2592000,DEFAULT_TTL=86400

async function notifyDO(env,id,path,body){
 if(!env.LIVE_ROOMS)return
 try{
  const stub=env.LIVE_ROOMS.get(env.LIVE_ROOMS.idFromName(id))
  await stub.fetch('https://live.internal'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 }catch{}
}

export default {
 async fetch(request,env){
  const url=new URL(request.url)
  if(!url.pathname.startsWith('/api/rooms/'))return env.ASSETS.fetch(request)
  const id=url.pathname.slice(11)
  const reply=(status,body=null,etag='',expiresAt='')=>new Response(body,{status,headers:{...headers,'X-Version':etag,...(expiresAt?{'X-Expires-At':String(expiresAt)}:{})}})
  if(!isHex64(id))return reply(400)
  const proof=request.headers.get('X-Room-Key')||''
  if(!isHex64(proof))return reply(403)
  if(await sha256(proof)!==id)return reply(403)
  const bucket=env.ROOMS,key='board/'+id
  const version=request.headers.get('X-Version')
  const readMeta=async()=>bucket.head?await bucket.head(key):await bucket.get(key,{})
  if(request.method==='GET'){
   const obj=await bucket.get(key,version?{onlyIf:{etagDoesNotMatch:version}}:{})
   if(!obj)return reply(404)
   const exp=Number(obj.customMetadata?.expiresAt)||0
   if(exp&&Date.now()>=exp){
    await bucket.delete(key)
    await notifyDO(env,id,'/end')
    return reply(404)
   }
   return obj.body?reply(200,obj.body,obj.etag,exp||''):reply(204,null,obj.etag||'',exp||'')
  }
  if(request.headers.get('Origin')!==url.origin)return reply(403)
  if(request.method==='DELETE'){
   const meta=await readMeta()
   if(meta?.customMetadata?.ownerHash){
    const ownerKey=request.headers.get('X-Owner-Key')||''
    if(!isHex64(ownerKey)||await sha256(ownerKey)!==meta.customMetadata.ownerHash)return reply(403)
   }
   await bucket.delete(key)
   await notifyDO(env,id,'/end')
   return reply(204)
  }
  if(request.method!=='PUT'||!version)return reply(400)
  const length=Number(request.headers.get('Content-Length'))
  if(!length||length>8000000)return reply(413)
  if(version==='new'){
   const editHash=request.headers.get('X-Edit-Hash')||''
   const ownerHash=request.headers.get('X-Owner-Hash')||''
   if((editHash&&!isHex64(editHash))||(ownerHash&&!isHex64(ownerHash)))return reply(400)
   const ttlHeader=request.headers.get('X-Room-TTL')
   const never=ttlHeader==='0'||ttlHeader==='never'
   const rawTtl=ttlHeader!==null?Number(ttlHeader):DEFAULT_TTL
   const ttl=never?0:(Number.isFinite(rawTtl)?Math.max(MIN_TTL,Math.min(MAX_TTL,Math.floor(rawTtl))):DEFAULT_TTL)
   const expiresAt=ttl?Date.now()+ttl*1000:0
   const customMetadata={...(expiresAt?{expiresAt:String(expiresAt)}:{}),...(editHash?{editHash}:{}),...(ownerHash?{ownerHash}:{})}
   const result=await bucket.put(key,request.body,{onlyIf:{etagDoesNotMatch:'*'},customMetadata})
   if(!result)return reply(409)
   await notifyDO(env,id,'/init',{roomId:id,editHash,ownerHash,expiresAt})
   return reply(200,null,result.etag,expiresAt||'')
  }
  const meta=await readMeta()
  if(!meta)return reply(404)
  const exp=Number(meta.customMetadata?.expiresAt)||0
  if(exp&&Date.now()>=exp){
   await bucket.delete(key)
   await notifyDO(env,id,'/end')
   return reply(404)
  }
  if(meta.customMetadata?.editHash){
   const editKey=request.headers.get('X-Edit-Key')||''
   if(!isHex64(editKey)||await sha256(editKey)!==meta.customMetadata.editHash)return reply(403)
  }
  const result=await bucket.put(key,request.body,{onlyIf:{etagMatches:version},...(meta.customMetadata?{customMetadata:meta.customMetadata}:{})})
  if(!result)return reply(409)
  await notifyDO(env,id,'/notify',{version:result.etag})
  return reply(200,null,result.etag,exp||'')
 }
}
