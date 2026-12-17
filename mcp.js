// Each capability addresses one temporary drawing queue. No local scene is uploaded.
const versions=['2025-11-25','2025-06-18','2025-03-26']
const types=['rectangle','ellipse','diamond','text','arrow','line']
const coord={type:'number',minimum:-10000,maximum:10000}
const size={type:'number',minimum:8,maximum:4000}
const properties={
 type:{enum:types,type:'string'},x:coord,y:coord,width:size,height:size,
 endX:coord,endY:coord,text:{type:'string',maxLength:400},
 stroke:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
 fill:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}
}
const tools=[
 {name:'draw_diagram',description:'Append editable elements to this board in order. Coordinates are relative to the initial viewport center, right and down positive. Use top-left x,y and width,height for shapes (default 180x90). Optional text labels. For arrows and lines supply x,y,endX,endY. Use one batch for a diagram. The board must open before expiry to receive queued edits.',
 inputSchema:{type:'object',additionalProperties:false,required:['elements'],properties:{elements:{type:'array',minItems:1,maxItems:80,items:{type:'object',additionalProperties:false,required:['type','x','y'],properties}}}}},
 {name:'list_drawings',description:'List AI submissions for this session only, including their coordinates. These are requests, not a live snapshot of the board.',inputSchema:{type:'object',properties:{},additionalProperties:false}}
]
export function validate(args){
 const items=args?.elements
 if(!Array.isArray(items)||!items.length||items.length>80||Object.keys(args).length!==1)throw Error('Send 1–80 elements.')
 for(const e of items){
  if(!types.includes(e?.type)||e.x==null||e.y==null)throw Error('Each element needs type, x and y.')
  for(const [k,v] of Object.entries(e)){
   if(!Object.hasOwn(properties,k))throw Error('Unknown field: '+k)
   const s=properties[k]
   if(s.type==='number'?(!Number.isFinite(v)||v<s.minimum||v>s.maximum):
     typeof v!=='string'||v.length>400||(s.pattern&&!new RegExp(s.pattern).test(v)))throw Error('Invalid '+k)
  }
  if(['arrow','line'].includes(e.type)&&(e.endX==null||e.endY==null||(e.x===e.endX&&e.y===e.endY)))throw Error('Supply a distinct endX and endY destination.')
  if(e.type==='text'&&!e.text?.trim())throw Error('Text cannot be empty.')
 }
 return items
}
const secret=()=>crypto.randomUUID()+crypto.randomUUID()
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}})
export async function routeAI(req,env,url){
 const origin=req.headers.get('Origin')
 if(origin&&origin!==url.origin)return json('Forbidden',403)
 const ns=env.AI_BOARDS
 if(url.pathname==='/api/ai'){
  if(req.method!=='POST'||origin!==url.origin)return json('Forbidden',403)
  if(!(await env.ROOM_CREATION.limit({key:'ai:'+ (req.headers.get('CF-Connecting-IP')||'local')})).success)return json('Try again in one minute',429)
  const id=ns.newUniqueId()
  const created=await ns.get(id).fetch('https://internal/create',{method:'POST'})
  return json({...await created.json(),id:id.toString()})
 }
 const match=url.pathname.match(/^\/(mcp|api\/ai)\/([a-f0-9]{64})$/)
 if(!match)return json('Missing',404)
 let id
 try{id=ns.idFromString(match[2])}catch{return json('Missing',404)}
 return ns.get(id).fetch(new Request('https://internal/'+match[1]+url.search,req))
}
export class BoardQueue{
 constructor(ctx){this.db=ctx.storage}
 async alarm(){await this.db.deleteAll()}
 async fetch(req){
  const url=new URL(req.url),db=this.db
  if(url.pathname==='/create'){
   const session={token:secret(),owner:secret(),expires:Date.now()+86400000}
   await db.setAlarm(session.expires)
   await db.put('session',session)
   return json(session)
  }
  const s=await db.get('session')
  if(!s||Date.now()>=s.expires)return json('Connection ended',410)
  const owner=url.pathname==='/api/ai'
  if(req.headers.get('Authorization')!=='Bearer '+(owner?s.owner:s.token))return json('Unauthorized',401)
  if(owner&&req.method==='DELETE'){await db.deleteAll();return json(true)}
  const entries=async after=>[...(await db.list({prefix:'batch-',startAfter:'batch-'+String(after).padStart(4,'0')})).values()]
  if(owner)return json(await entries(Number(url.searchParams.get('after'))||0))
  if(req.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}})
  const version=req.headers.get('MCP-Protocol-Version')
  if(version&&!versions.includes(version))return json('Unsupported protocol',400)
  let msg
  try{
   const reader=req.body.getReader(),decoder=new TextDecoder()
   let body='',bytes=0
   while(true){
    const {done,value}=await reader.read()
    if(done)break
    if((bytes+=value.length)>32000)return json('Request too large',413)
    body+=decoder.decode(value,{stream:true})
   }
   msg=JSON.parse(body+decoder.decode())
  }catch{return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
  const id=msg?.id??null
  const fail=(code,message)=>json({jsonrpc:'2.0',id,error:{code,message}})
  const ok=result=>json({jsonrpc:'2.0',id,result})
  if(msg?.jsonrpc!=='2.0'||typeof msg.method!=='string')return fail(-32600,'Invalid request')
  if(id===null)return new Response(null,{status:202})
  const p=msg.params
  if(msg.method==='initialize')return ok({protocolVersion:versions.includes(p?.protocolVersion)?p.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'CloudCanvas',version:'1.0.0'}})
  if(msg.method==='ping')return ok({})
  if(msg.method==='tools/list')return ok({tools})
  if(msg.method!=='tools/call')return fail(-32601,'Method not found')
  const result=(text,isError=false)=>ok({content:[{type:'text',text}],isError})
  if(p?.name==='list_drawings')return result(JSON.stringify(await entries(0)))
  if(p?.name!=='draw_diagram')return fail(-32602,'Unknown tool')
  let elements
  try{elements=validate(p.arguments)}catch(e){return result(e.message,true)}
  return db.transaction(async tx=>{
   const current=await tx.get('session')
   if(!current||Date.now()>=current.expires)return json('Connection ended',410)
   const {seq=0,count=0,bytes=0}=current
   if(count+elements.length>500||bytes+JSON.stringify(elements).length>100000)return result('Session drawing limit reached.',true)
   await tx.put('batch-'+String(seq+1).padStart(4,'0'),{seq:seq+1,elements})
   await tx.put('session',{...current,seq:seq+1,count:count+elements.length,bytes:bytes+JSON.stringify(elements).length})
   return result('Queued drawing '+(seq+1))
  })
 }
}
