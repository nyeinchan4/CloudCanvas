const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const sha256Text=async text=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))))
const isHex64=s=>/^[a-f0-9]{64}$/.test(s||'')
const stream=(bytes,transform)=>new Blob([bytes]).stream().pipeThrough(transform)
const toBase64=bytes=>{
 let s=''
 for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
 return btoa(s)
}
const fromBase64=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0))

const ADJECTIVES=['Amber','Bright','Calm','Clever','Cobalt','Coral','Crisp','Golden','Jolly','Kind','Lively','Lunar','Misty','Nimble','Noble','Quiet','Rapid','Silver','Solar','Steady','Sunny','Swift','Vivid','Warm']
const NOUNS=['Badger','Condor','Dolphin','Eagle','Falcon','Finch','Fox','Gecko','Hawk','Heron','Koala','Lynx','Marten','Orca','Otter','Owl','Panda','Puma','Raven','Robin','Seal','Tiger','Whale','Wolf']

export const secret=()=>hex(crypto.getRandomValues(new Uint8Array(32)))

export function generateUsername(){
 const buf=crypto.getRandomValues(new Uint8Array(2))
 return ADJECTIVES[buf[0]%ADJECTIVES.length]+' '+NOUNS[buf[1]%NOUNS.length]
}

export function createRoomCredentials(){
 const encKey=secret(),editSecret=secret(),ownerSecret=secret()
 return {encKey,editSecret,ownerSecret,editToken:encKey+'.'+editSecret,viewToken:encKey}
}

export function parseShareHash(hash){
 const live=hash.match(/^#live=([a-f0-9]{64})(?:\.([a-f0-9]{64}))?$/)
 if(live)return {mode:'edit',token:live[2]?live[1]+'.'+live[2]:live[1],encKey:live[1],editSecret:live[2]||'',legacy:!live[2]}
 const view=hash.match(/^#view=([a-f0-9]{64})$/)
 if(view)return {mode:'view',token:view[1],encKey:view[1],editSecret:'',legacy:false}
 return null
}

const OWNER_PREFIX='cc-room-owner:'
export function saveOwnerSecret(id,ownerSecret){
 try{localStorage.setItem(OWNER_PREFIX+id,ownerSecret)}catch{}
}
export function loadOwnerSecret(id){
 try{return localStorage.getItem(OWNER_PREFIX+id)||''}catch{return ''}
}
export function clearOwnerSecret(id){
 try{localStorage.removeItem(OWNER_PREFIX+id)}catch{}
}

export function formatExpiry(expiresAt){
 if(!expiresAt)return ''
 const ms=expiresAt-Date.now()
 if(ms<=0)return 'Expired'
 const mins=Math.ceil(ms/60000)
 if(mins<60)return mins+'m'
 const hrs=Math.floor(mins/60),remM=mins%60
 if(hrs<48)return remM?hrs+'h '+remM+'m':hrs+'h'
 const days=Math.floor(hrs/24),remH=hrs%24
 return remH?days+'d '+remH+'h':days+'d'
}

export async function room(token,opts={}){
 const parts=String(token||'').split('.')
 const encKey=parts[0]
 const editSecret=opts.editSecret||(parts.length===2?parts[1]:'')
 if(!isHex64(encKey)||(parts.length>2)||(editSecret&&!isHex64(editSecret)))throw Error('Invalid invitation')
 const bytes=Uint8Array.from(encKey.match(/../g),s=>parseInt(s,16))
 const proof=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
 const id=await sha256Text(proof)
 const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
 const ownerSecret=opts.ownerSecret||loadOwnerSecret(id)
 const editHash=editSecret?await sha256Text(editSecret):''
 const ownerHash=ownerSecret?await sha256Text(ownerSecret):''
 const role=opts.mode==='view'?'view':'edit'
 let expiresAt=null

 async function send(method,version,body,extraHeaders={}){
  const headers={'X-Room-Key':proof,...(version?{'X-Version':version}:{}),...extraHeaders}
  const r=await fetch('/api/rooms/'+id,{method,cache:'no-store',headers,body,signal:AbortSignal.timeout(15000)})
  const exp=Number(r.headers.get('X-Expires-At'))
  if(exp)expiresAt=exp
  if(r.status===404)throw Error('Session ended or link invalid')
  if(r.status===403)throw Error(method==='DELETE'?'Only the session host can end this session':'Permission denied')
  if(r.status===413)throw Error('Session exceeds 8 MB compressed')
  if(r.status===429)throw Error('Rate limit reached · Retrying…')
  if(!r.ok&&r.status!==409)throw Error('Connection interrupted')
  return r
 }
 async function encryptJson(obj){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const plain=new TextEncoder().encode(JSON.stringify(obj))
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain))
  const out=new Uint8Array(12+cipher.length)
  out.set(iv,0);out.set(cipher,12)
  return toBase64(out)
 }
 async function decryptJson(b64){
  const buf=fromBase64(b64)
  if(buf.length<13)throw Error('Malformed frame')
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.subarray(0,12)},key,buf.subarray(12))
  return JSON.parse(new TextDecoder().decode(plain))
 }

 const client={
  id,
  role,
  canEdit:role==='edit',
  isOwner:Boolean(ownerSecret),
  viewToken:encKey,
  editToken:editSecret?encKey+'.'+editSecret:(role==='edit'?encKey:null),
  get expiresAt(){return expiresAt},
  encryptJson,
  decryptJson,
  async write(scene,version='new',writeOpts={}){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const zipped=await new Response(stream(JSON.stringify(scene),new CompressionStream('gzip'))).arrayBuffer()
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,zipped)
   const extra={}
   if(version==='new'){
    if(editHash)extra['X-Edit-Hash']=editHash
    if(ownerHash)extra['X-Owner-Hash']=ownerHash
    if(writeOpts.ttl!==undefined&&writeOpts.ttl!==null)extra['X-Room-TTL']=String(writeOpts.ttl)
   }else if(editSecret){
    extra['X-Edit-Key']=editSecret
   }
   const r=await send('PUT',version,new Blob([iv,cipher]),extra)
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
   return {...scene,version:response.headers.get('X-Version'),...(expiresAt?{expiresAt}:{})}
  },
  async end(overrideOwnerSecret){
   const secretToUse=overrideOwnerSecret||ownerSecret
   const r=await send('DELETE',null,null,secretToUse?{'X-Owner-Key':secretToUse}:{})
   clearOwnerSecret(id)
   return r
  },
  connect(handlers={}){
   let ws=null,closed=false,retryTimer=null,pingTimer=null,attempt=0
   const open=()=>{
    if(closed||typeof WebSocket==='undefined'||typeof location==='undefined')return
    const proto=location.protocol==='https:'?'wss:':'ws:'
    const params=new URLSearchParams({k:proof})
    if(role==='edit'&&editSecret)params.set('e',editSecret)
    const socket=new WebSocket(proto+'//'+location.host+'/api/rooms/'+id+'/ws?'+params)
    ws=socket
    socket.onopen=()=>{
     attempt=0
     clearInterval(pingTimer)
     pingTimer=setInterval(()=>{if(socket.readyState===1)socket.send('{"type":"ping"}')},25000)
     handlers.onStatus?.('connected')
    }
    socket.onmessage=async ev=>{
     let msg
     try{msg=JSON.parse(ev.data)}catch{return}
     if(msg.type==='welcome'){
      if(msg.expiresAt)expiresAt=msg.expiresAt
      handlers.onWelcome?.(msg)
     }else if(msg.type==='presence'){
      handlers.onPresence?.(msg.peers)
     }else if(msg.type==='leave'){
      handlers.onLeave?.(msg.peerId,msg.peers)
     }else if(msg.type==='ended'){
      closed=true
      handlers.onEnded?.()
     }else if(msg.type==='sync'){
      handlers.onSync?.(msg.version)
     }else if(msg.type==='cursor'&&msg.data){
      try{handlers.onCursor?.(msg.peerId,await decryptJson(msg.data))}catch{}
     }else if(msg.type==='scene'&&msg.data){
      try{handlers.onScene?.(msg.peerId,await decryptJson(msg.data),msg.version)}catch{}
     }
    }
    socket.onclose=ev=>{
     clearInterval(pingTimer)
     if(ws===socket)ws=null
     if(ev.code===4004){closed=true;handlers.onEnded?.();return}
     if(closed)return
     handlers.onStatus?.('reconnecting')
     const delay=Math.min(5000,1000*Math.pow(1.6,attempt++))
     retryTimer=setTimeout(open,delay)
    }
    socket.onerror=()=>{}
   }
   open()
   return {
    get connected(){return ws?.readyState===1},
    async sendCursor(payload){
     if(ws?.readyState!==1)return
     try{ws.send(JSON.stringify({type:'cursor',data:await encryptJson(payload)}))}catch{}
    },
    async sendScene(payload,version=''){
     if(ws?.readyState!==1||role!=='edit')return false
     try{
      const data=await encryptJson(payload)
      if(data.length>480000)return false
      ws.send(JSON.stringify({type:'scene',data,version}))
      return true
     }catch{return false}
    },
    close(){
     closed=true
     clearTimeout(retryTimer)
     clearInterval(pingTimer)
     try{ws?.close(1000,'Closed')}catch{}
     ws=null
    }
   }
  }
 }
 return client
}

export function snapshot(elements,files){
 const used={}
 for(const e of elements)if(!e.isDeleted&&e.fileId&&files[e.fileId])used[e.fileId]=files[e.fileId]
 return {elements,files:used}
}
export const fingerprint=elements=>JSON.stringify(elements.map(e=>[e.id,e.version,e.versionNonce,e.isDeleted,e.index]))
