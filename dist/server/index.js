const headers={'Cache-Control':'private, no-store','Content-Type':'application/octet-stream'}
export default {
 async fetch(request,env){
  const url=new URL(request.url)
  if(!url.pathname.startsWith('/api/rooms/'))return env.ASSETS.fetch(request)
  const id=url.pathname.slice(11)
  const reply=(status,body=null,etag='')=>new Response(body,{status,headers:{...headers,'X-Version':etag}})
  if(!/^[a-f0-9]{64}$/.test(id))return reply(400)
  const proof=request.headers.get('X-Room-Key')||''
  if(!/^[a-f0-9]{64}$/.test(proof))return reply(403)
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof))
  if(Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')!==id)return reply(403)
  const bucket=env.ROOMS,key='board/'+id
  const version=request.headers.get('X-Version')
  if(request.method==='GET'){
   const obj=await bucket.get(key,version?{onlyIf:{etagDoesNotMatch:version}}:{})
   if(!obj)return reply(404)
   return obj.body?reply(200,obj.body,obj.etag):reply(204)
  }
  if(request.headers.get('Origin')!==url.origin)return reply(403)
  if(request.method==='DELETE'){
   await bucket.delete(key)
   return reply(204)
  }
  if(request.method!=='PUT'||!version)return reply(400)
  const length=Number(request.headers.get('Content-Length'))
  if(!length||length>8000000)return reply(413)
  const result=await bucket.put(key,request.body,{onlyIf:version==='new'?{etagDoesNotMatch:'*'}:{etagMatches:version}})
  return result?reply(200,null,result.etag):reply(409)
 }
}
