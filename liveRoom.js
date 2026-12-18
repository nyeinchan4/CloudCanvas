const hex=buf=>Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('')
const sha256=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))
const MAX_WS_MESSAGE=512*1024

export class LiveRoom{
 constructor(ctx,env){
  this.ctx=ctx
  this.env=env
 }
 async fetch(request){
  const url=new URL(request.url)
  if(request.method==='POST'&&url.pathname==='/init'){
   const {roomId,editHash,ownerHash,expiresAt}=await request.json()
   await this.ctx.storage.put({roomId,editHash:editHash||'',ownerHash:ownerHash||'',expiresAt:Number(expiresAt)||0})
   if(expiresAt)await this.ctx.storage.setAlarm(Number(expiresAt))
   return new Response(null,{status:204})
  }
  if(request.method==='POST'&&url.pathname==='/notify'){
   const {version}=await request.json()
   this.broadcast(JSON.stringify({type:'sync',version}))
   return new Response(null,{status:204})
  }
  if(request.method==='POST'&&url.pathname==='/end'){
   await this.teardown(false)
   return new Response(null,{status:204})
  }
  if(request.headers.get('Upgrade')?.toLowerCase()==='websocket'){
   return this.handleUpgrade(request,url)
  }
  return new Response('Not found',{status:404})
 }
 async handleUpgrade(request,url){
  const roomId=url.searchParams.get('id')||''
  const proof=url.searchParams.get('k')||''
  const editKey=url.searchParams.get('e')||''
  if(!/^[a-f0-9]{64}$/.test(roomId)||!/^[a-f0-9]{64}$/.test(proof))return new Response(null,{status:403})
  if(await sha256(proof)!==roomId)return new Response(null,{status:403})
  let meta=await this.ctx.storage.get(['roomId','editHash','ownerHash','expiresAt'])
  let expiresAt=meta.get('expiresAt')||0
  let editHash=meta.get('editHash')||''
  if(!meta.get('roomId')){
   const head=await this.env.ROOMS.head('board/'+roomId)
   if(!head)return new Response(null,{status:404})
   editHash=head.customMetadata?.editHash||''
   const ownerHash=head.customMetadata?.ownerHash||''
   expiresAt=Number(head.customMetadata?.expiresAt)||0
   await this.ctx.storage.put({roomId,editHash,ownerHash,expiresAt})
   if(expiresAt)await this.ctx.storage.setAlarm(expiresAt)
  }
  if(expiresAt&&Date.now()>=expiresAt){
   await this.teardown(true)
   return new Response(null,{status:404})
  }
  let role='view'
  if(!editHash){
   role='edit'
  }else if(/^[a-f0-9]{64}$/.test(editKey)&&await sha256(editKey)===editHash){
   role='edit'
  }
  const pair=new WebSocketPair()
  const [client,server]=Object.values(pair)
  const peerId=hex(crypto.getRandomValues(new Uint8Array(6)))
  this.ctx.acceptWebSocket(server)
  server.serializeAttachment({peerId,role,roomId})
  const peers=this.ctx.getWebSockets().length
  server.send(JSON.stringify({type:'welcome',peerId,role,peers,expiresAt:expiresAt||null}))
  this.broadcast(JSON.stringify({type:'presence',peers}),server)
  return new Response(null,{status:101,webSocket:client})
 }
 async webSocketMessage(ws,raw){
  if(typeof raw!=='string'||raw.length>MAX_WS_MESSAGE)return
  let msg
  try{msg=JSON.parse(raw)}catch{return}
  if(msg.type==='ping'){ws.send(JSON.stringify({type:'pong'}));return}
  const expiresAt=await this.ctx.storage.get('expiresAt')
  if(expiresAt&&Date.now()>=expiresAt){await this.teardown(true);return}
  const info=ws.deserializeAttachment()||{}
  if(!info.peerId)return
  if(msg.type==='cursor'&&typeof msg.data==='string'&&msg.data.length<=4096){
   this.broadcast(JSON.stringify({type:'cursor',peerId:info.peerId,data:msg.data}),ws)
   return
  }
  if(msg.type==='scene'&&info.role==='edit'&&typeof msg.data==='string'){
   this.broadcast(JSON.stringify({type:'scene',peerId:info.peerId,data:msg.data,version:typeof msg.version==='string'?msg.version:''}),ws)
  }
 }
 async webSocketClose(ws){
  this.notifyLeave(ws)
 }
 async webSocketError(ws){
  try{ws.close(1011,'Socket error')}catch{}
  this.notifyLeave(ws)
 }
 notifyLeave(ws){
  const info=ws.deserializeAttachment?.()
  const remaining=this.ctx.getWebSockets().filter(s=>s!==ws).length
  if(info?.peerId)this.broadcast(JSON.stringify({type:'leave',peerId:info.peerId,peers:remaining}),ws)
 }
 broadcast(payload,except=null){
  for(const ws of this.ctx.getWebSockets()){
   if(ws===except)continue
   try{ws.send(payload)}catch{}
  }
 }
 async teardown(deleteObject){
  const roomId=await this.ctx.storage.get('roomId')
  this.broadcast(JSON.stringify({type:'ended'}))
  for(const ws of this.ctx.getWebSockets()){
   try{ws.close(4004,'Session ended')}catch{}
  }
  if(deleteObject&&roomId){
   try{await this.env.ROOMS.delete('board/'+roomId)}catch{}
  }
  await this.ctx.storage.deleteAlarm()
  await this.ctx.storage.deleteAll()
 }
 async alarm(){
  await this.teardown(true)
 }
}
