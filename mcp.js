import {searchIcons,resolveIcon,resolveGroupPreset} from './iconIndex.js'

// Each capability addresses one temporary board-scoped MCP session (24h TTL).
const versions=['2025-11-25','2025-06-18','2025-03-26']
const legacyTypes=['rectangle','ellipse','diamond','text','arrow','line']
const elementTypes=['rectangle','ellipse','diamond','text','arrow','line','icon','group']
const hexPattern='^#[0-9a-fA-F]{6}$'
const fillPattern='^(#[0-9a-fA-F]{6}|transparent)$'
const coord={type:'number',minimum:-10000,maximum:10000}
const wideCoord={type:'number',minimum:-50000,maximum:50000}
const size={type:'number',minimum:8,maximum:4000}
const wideSize={type:'number',minimum:8,maximum:10000}
const arrowheads=['none','arrow','bar','dot','triangle']
const strokeStyles=['solid','dashed','dotted']
const modes=['Personal','Professional']
const fonts=['Inter','Roboto','Open Sans']

const legacyProperties={
 type:{enum:legacyTypes,type:'string'},x:coord,y:coord,width:size,height:size,
 endX:coord,endY:coord,text:{type:'string',maxLength:400},
 stroke:{type:'string',pattern:hexPattern},
 fill:{type:'string',pattern:hexPattern}
}

const pointTuple={type:'array',minItems:2,maxItems:2,items:wideCoord}

const addElementProperties={
 id:{type:'string',maxLength:80,description:'Optional caller-supplied ID for referencing in connectors, updates, or groups.'},
 type:{type:'string',enum:elementTypes},
 x:wideCoord,y:wideCoord,width:wideSize,height:wideSize,
 endX:wideCoord,endY:wideCoord,
 points:{type:'array',minItems:2,maxItems:20,items:pointTuple,description:'Optional relative waypoints [[0,0],[dx,dy],...] for multi-segment lines/arrows.'},
 startId:{type:'string',maxLength:80,description:'Element ID to bind connector start to.'},
 endId:{type:'string',maxLength:80,description:'Element ID to bind connector end to.'},
 startArrowhead:{type:'string',enum:arrowheads},
 endArrowhead:{type:'string',enum:arrowheads},
 text:{type:'string',maxLength:1000},
 fontSize:{type:'number',minimum:8,maximum:96},
 textAlign:{type:'string',enum:['left','center','right']},
 stroke:{type:'string',pattern:hexPattern},
 fill:{type:'string',pattern:fillPattern},
 strokeStyle:{type:'string',enum:strokeStyles},
 strokeWidth:{type:'number',minimum:1,maximum:8},
 opacity:{type:'number',minimum:0,maximum:100},
 provider:{type:'string',enum:['aws','azure'],description:'Cloud provider for type="icon".'},
 icon:{type:'string',maxLength:120,description:'Icon name or id from search_icons for type="icon" (e.g. "EC2", "aws:S3", "azure:Virtual Machine").'},
 preset:{type:'string',maxLength:120,description:'AWS group preset name from search_icons for type="group" (e.g. "VPC", "Public subnet", "Private subnet", "Region", "Availability Zone", "AWS Cloud", "Security group").'},
 groupIds:{type:'array',maxItems:10,items:{type:'string',maxLength:80}}
}

const updateElementProperties={
 id:{type:'string',maxLength:80},
 x:wideCoord,y:wideCoord,width:wideSize,height:wideSize,
 endX:wideCoord,endY:wideCoord,
 points:{type:'array',minItems:2,maxItems:20,items:pointTuple},
 startId:{type:['string','null'],maxLength:80},
 endId:{type:['string','null'],maxLength:80},
 startArrowhead:{type:'string',enum:arrowheads},
 endArrowhead:{type:'string',enum:arrowheads},
 text:{type:'string',maxLength:1000},
 fontSize:{type:'number',minimum:8,maximum:96},
 textAlign:{type:'string',enum:['left','center','right']},
 stroke:{type:'string',pattern:hexPattern},
 fill:{type:'string',pattern:fillPattern},
 strokeStyle:{type:'string',enum:strokeStyles},
 strokeWidth:{type:'number',minimum:1,maximum:8},
 opacity:{type:'number',minimum:0,maximum:100},
 groupIds:{type:'array',maxItems:10,items:{type:'string',maxLength:80}}
}

export const tools=[
 {
  name:'get_board',
  description:'Read the current live whiteboard state: mode (Personal/Professional), font, viewport center, connection status, and existing elements with IDs, coordinates, labels, styles, groups and bindings.',
  inputSchema:{
   type:'object',additionalProperties:false,
   properties:{
    includeElements:{type:'boolean',description:'Include full element list (default true).'},
    filterType:{type:'string',enum:['all','rectangle','ellipse','diamond','text','arrow','line','image','group'],description:'Optional element type filter (default all).'}
   }
  }
 },
 {
  name:'set_board_mode',
  description:'Switch the whiteboard between Personal (hand-drawn) and Professional (sharp architectural style) mode, with optional font and restyling of existing elements.',
  inputSchema:{
   type:'object',additionalProperties:false,required:['mode'],
   properties:{
    mode:{type:'string',enum:modes},
    font:{type:'string',enum:fonts,description:'Font for Professional mode (default Inter).'},
    applyToExisting:{type:'boolean',description:'Also restyle existing shapes, connectors and text on the board (default false).'}
   }
  }
 },
 {
  name:'search_icons',
  description:'Search built-in AWS service icons, Azure service icons, and AWS architecture group presets (VPC, Public subnet, Private subnet, Region, Availability Zone, AWS Cloud, Security group, etc.).',
  inputSchema:{
   type:'object',additionalProperties:false,
   properties:{
    query:{type:'string',maxLength:120,description:'Search keyword or abbreviation (e.g. "ec2", "vpc", "alb", "aks", "subnet"). Omit to list popular items.'},
    provider:{type:'string',enum:['all','aws','azure'],description:'Filter by cloud provider (default all).'},
    kind:{type:'string',enum:['all','icon','group'],description:'Filter by service icons or architecture groups (default all).'},
    limit:{type:'integer',minimum:1,maximum:100,description:'Maximum results (default 25).'}
   }
  }
 },
 {
  name:'add_elements',
  description:'Add native shapes, AWS/Azure cloud icons, AWS architecture group containers, text, and connectors (with optional startId/endId bindings) to the whiteboard. Uses scene coordinates by default (matching get_board). Returns assigned element IDs.',
  inputSchema:{
   type:'object',additionalProperties:false,required:['elements'],
   properties:{
    elements:{type:'array',minItems:1,maxItems:200,items:{type:'object',additionalProperties:false,required:['type','x','y'],properties:addElementProperties}},
    coordinateMode:{type:'string',enum:['scene','relative'],description:'"scene" (default) uses absolute whiteboard coordinates; "relative" offsets from viewport center.'},
    scrollToContent:{type:'boolean',description:'Fit viewport to newly added elements (default false).'}
   }
  }
 },
 {
  name:'update_elements',
  description:'Modify existing whiteboard elements by ID (position, size, text/label, colors, stroke style, connector endpoints/bindings, or groups).',
  inputSchema:{
   type:'object',additionalProperties:false,required:['updates'],
   properties:{
    updates:{type:'array',minItems:1,maxItems:200,items:{type:'object',additionalProperties:false,required:['id'],properties:updateElementProperties}}
   }
  }
 },
 {
  name:'delete_elements',
  description:'Delete elements from the whiteboard by their IDs (including bound labels and child parts of AWS group frames).',
  inputSchema:{
   type:'object',additionalProperties:false,required:['ids'],
   properties:{
    ids:{type:'array',minItems:1,maxItems:200,items:{type:'string',minLength:1,maxLength:80}}
   }
  }
 },
 {
  name:'group_elements',
  description:'Group elements together (optionally wrapping them in a visual AWS architecture group preset such as VPC, Public subnet, Private subnet, Availability Zone, or Security group), or ungroup elements.',
  inputSchema:{
   type:'object',additionalProperties:false,required:['elementIds'],
   properties:{
    action:{type:'string',enum:['group','ungroup'],description:'"group" (default) or "ungroup".'},
    elementIds:{type:'array',minItems:1,maxItems:200,items:{type:'string',minLength:1,maxLength:80}},
    groupId:{type:'string',maxLength:80,description:'Optional explicit group ID (or specific group ID to remove when ungrouping).'},
    preset:{type:'string',maxLength:120,description:'Optional AWS group preset from search_icons to create a visual container around the elements.'},
    label:{type:'string',maxLength:200,description:'Optional custom title for the visual group container.'},
    padding:{type:'number',minimum:10,maximum:200,description:'Padding around grouped elements when creating a visual container (default 40).'}
   }
  }
 },
 {
  name:'import_drawio',
  description:'Import a complete draw.io (.drawio / mxfile / mxGraphModel) XML diagram onto the whiteboard with native AWS/Azure icon and group resolution.',
  inputSchema:{
   type:'object',additionalProperties:false,required:['xml'],
   properties:{
    xml:{type:'string',minLength:10,maxLength:1500000,description:'Full draw.io XML document (<mxfile> or <mxGraphModel>).'},
    pageIndex:{type:'integer',minimum:0,maximum:50,description:'Zero-based diagram page index (default 0).'},
    append:{type:'boolean',description:'Append beside existing content (default true). Set false to replace the current board.'}
   }
  }
 },
 {
  name:'export_drawio',
  description:'Export the current whiteboard architecture as editable draw.io XML. Requires the whiteboard tab to be open.',
  inputSchema:{type:'object',properties:{},additionalProperties:false}
 },
 {
  name:'get_board_preview',
  description:'Render a visual PNG or SVG preview of the current whiteboard so you can visually verify layout, labels, icons, and connections. Requires the whiteboard tab to be open.',
  inputSchema:{
   type:'object',additionalProperties:false,
   properties:{
    format:{type:'string',enum:['png','svg'],description:'Preview format (default png).'},
    maxWidth:{type:'integer',minimum:200,maximum:2400,description:'Maximum width in pixels for PNG preview (default 1200).'},
    darkMode:{type:'boolean',description:'Render with dark background (default false).'},
    padding:{type:'integer',minimum:0,maximum:100,description:'Canvas padding in pixels (default 20).'}
   }
  }
 },
 {
  name:'draw_diagram',
  description:'Legacy tool: append basic editable elements relative to viewport center. Prefer add_elements for cloud icons, AWS groups, bindings, and IDs.',
  inputSchema:{type:'object',additionalProperties:false,required:['elements'],properties:{elements:{type:'array',minItems:1,maxItems:80,items:{type:'object',additionalProperties:false,required:['type','x','y'],properties:legacyProperties}}}}
 },
 {
  name:'list_drawings',
  description:'List queued AI operations submitted during this session.',
  inputSchema:{type:'object',properties:{},additionalProperties:false}
 }
]

const hexRe=new RegExp(hexPattern)
const fillRe=new RegExp(fillPattern)
const isNum=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
const isId=v=>typeof v==='string'&&v.length>=1&&v.length<=80

export function validate(args){
 const items=args?.elements
 if(!Array.isArray(items)||!items.length||items.length>80||Object.keys(args).length!==1)throw Error('Send 1–80 elements.')
 for(const e of items){
  if(!legacyTypes.includes(e?.type)||e.x==null||e.y==null)throw Error('Each element needs type, x and y.')
  for(const [k,v] of Object.entries(e)){
   if(!Object.hasOwn(legacyProperties,k))throw Error('Unknown field: '+k)
   const s=legacyProperties[k]
   if(s.type==='number'?(!Number.isFinite(v)||v<s.minimum||v>s.maximum):
     typeof v!=='string'||v.length>400||(s.pattern&&!new RegExp(s.pattern).test(v)))throw Error('Invalid '+k)
  }
  if(['arrow','line'].includes(e.type)&&(e.endX==null||e.endY==null||(e.x===e.endX&&e.y===e.endY)))throw Error('Supply a distinct endX and endY destination.')
  if(e.type==='text'&&!e.text?.trim())throw Error('Text cannot be empty.')
 }
 return items
}

function validateSharedFields(e,allowedKeys){
 for(const [k,v] of Object.entries(e)){
  if(!allowedKeys.has(k))throw Error('Unknown field: '+k)
  if(k==='x'||k==='y'||k==='endX'||k==='endY'){if(!isNum(v,-50000,50000))throw Error('Invalid '+k)}
  else if(k==='width'||k==='height'){if(!isNum(v,8,10000))throw Error('Invalid '+k)}
  else if(k==='fontSize'){if(!isNum(v,8,96))throw Error('Invalid fontSize')}
  else if(k==='strokeWidth'){if(!isNum(v,1,8))throw Error('Invalid strokeWidth')}
  else if(k==='opacity'){if(!isNum(v,0,100))throw Error('Invalid opacity')}
  else if(k==='stroke'){if(typeof v!=='string'||!hexRe.test(v))throw Error('Invalid stroke color')}
  else if(k==='fill'){if(typeof v!=='string'||!fillRe.test(v))throw Error('Invalid fill color')}
  else if(k==='strokeStyle'){if(!strokeStyles.includes(v))throw Error('Invalid strokeStyle')}
  else if(k==='textAlign'){if(!['left','center','right'].includes(v))throw Error('Invalid textAlign')}
  else if(k==='startArrowhead'||k==='endArrowhead'){if(!arrowheads.includes(v))throw Error('Invalid '+k)}
  else if(k==='text'){if(typeof v!=='string'||v.length>1000)throw Error('Invalid text')}
  else if(k==='id'){if(!isId(v))throw Error('Invalid id')}
  else if(k==='startId'||k==='endId'){if(v!==null&&!isId(v))throw Error('Invalid '+k)}
  else if(k==='provider'){if(v!=='aws'&&v!=='azure')throw Error('Invalid provider')}
  else if(k==='icon'||k==='preset'){if(typeof v!=='string'||!v.trim()||v.length>120)throw Error('Invalid '+k)}
  else if(k==='groupIds'){
   if(!Array.isArray(v)||v.length>10||!v.every(isId))throw Error('Invalid groupIds')
  }else if(k==='points'){
   if(!Array.isArray(v)||v.length<2||v.length>20||!v.every(p=>Array.isArray(p)&&p.length===2&&isNum(p[0],-50000,50000)&&isNum(p[1],-50000,50000)))throw Error('Invalid points')
  }
 }
}

const addKeys=new Set(Object.keys(addElementProperties))
const updateKeys=new Set(Object.keys(updateElementProperties))

export function validateAddElements(args){
 if(!args||typeof args!=='object')throw Error('Arguments object required.')
 for(const k of Object.keys(args))if(!['elements','coordinateMode','scrollToContent'].includes(k))throw Error('Unknown argument: '+k)
 const items=args.elements
 if(!Array.isArray(items)||!items.length||items.length>200)throw Error('Send 1–200 elements.')
 const coordinateMode=args.coordinateMode??'scene'
 if(coordinateMode!=='scene'&&coordinateMode!=='relative')throw Error('coordinateMode must be "scene" or "relative".')
 const scrollToContent=Boolean(args.scrollToContent)
 const normalized=[]
 const usedIds=new Set()
 for(const raw of items){
  if(!raw||typeof raw!=='object'||!elementTypes.includes(raw.type)||raw.x==null||raw.y==null)throw Error('Each element needs type, x and y.')
  validateSharedFields(raw,addKeys)
  const id=raw.id||'cc-'+crypto.randomUUID().slice(0,12)
  if(usedIds.has(id))throw Error('Duplicate element id in batch: '+id)
  usedIds.add(id)
  const item={...raw,id}
  if(item.type==='text'&&!item.text?.trim())throw Error('Text element cannot be empty.')
  if(item.type==='arrow'||item.type==='line'){
   const hasEndpoints=item.endX!=null&&item.endY!=null
   const hasBindings=Boolean(item.startId&&item.endId)
   const hasPoints=Array.isArray(item.points)
   if(!hasEndpoints&&!hasBindings&&!hasPoints)throw Error('Connector needs endX/endY, points, or both startId and endId.')
   if(hasEndpoints&&!hasBindings&&!hasPoints&&item.x===item.endX&&item.y===item.endY)throw Error('Supply a distinct endX and endY destination.')
  }
  if(item.type==='icon'){
   if(!item.icon)throw Error('Icon element requires "icon" name (use search_icons).')
   const resolved=resolveIcon(item.icon,item.provider)
   if(!resolved){
    const hint=searchIcons({query:item.icon,provider:item.provider||'all',kind:'icon',limit:3}).results.map(r=>r.id).join(', ')
    throw Error(`Unknown icon "${item.icon}".`+(hint?` Closest matches: ${hint}`:' Use search_icons to browse available icons.'))
   }
   item.provider=resolved.provider
   item.icon=resolved.name
  }
  if(item.type==='group'){
   if(!item.preset)throw Error('Group element requires "preset" (e.g. "VPC", "Public subnet", "Availability Zone").')
   const resolved=resolveGroupPreset(item.preset)
   if(!resolved){
    const hint=searchIcons({query:item.preset,kind:'group',limit:5}).results.map(r=>r.preset).join(', ')
    throw Error(`Unknown group preset "${item.preset}".`+(hint?` Closest matches: ${hint}`:' Use search_icons with kind="group".'))
   }
   item.preset=resolved.preset
  }
  normalized.push(item)
 }
 return {elements:normalized,coordinateMode,scrollToContent}
}

export function validateUpdateElements(args){
 if(!args||typeof args!=='object')throw Error('Arguments object required.')
 for(const k of Object.keys(args))if(k!=='updates')throw Error('Unknown argument: '+k)
 const updates=args.updates
 if(!Array.isArray(updates)||!updates.length||updates.length>200)throw Error('Send 1–200 updates.')
 for(const u of updates){
  if(!u||typeof u!=='object'||!isId(u.id))throw Error('Each update requires a valid id.')
  if(Object.keys(u).length<2)throw Error('Each update must change at least one property.')
  validateSharedFields(u,updateKeys)
 }
 return updates
}

export function validateDeleteElements(args){
 if(!args||typeof args!=='object')throw Error('Arguments object required.')
 for(const k of Object.keys(args))if(k!=='ids')throw Error('Unknown argument: '+k)
 const ids=args.ids
 if(!Array.isArray(ids)||!ids.length||ids.length>200||!ids.every(isId))throw Error('Send 1–200 valid element IDs.')
 return [...new Set(ids)]
}

export function validateSetBoardMode(args){
 if(!args||typeof args!=='object')throw Error('Arguments object required.')
 for(const k of Object.keys(args))if(!['mode','font','applyToExisting'].includes(k))throw Error('Unknown argument: '+k)
 if(!modes.includes(args.mode))throw Error('mode must be "Personal" or "Professional".')
 const font=args.font??'Inter'
 if(!fonts.includes(font))throw Error('font must be Inter, Roboto, or Open Sans.')
 return {mode:args.mode,font,applyToExisting:Boolean(args.applyToExisting)}
}

export function validateGroupElements(args){
 if(!args||typeof args!=='object')throw Error('Arguments object required.')
 for(const k of Object.keys(args))if(!['action','elementIds','groupId','preset','label','padding'].includes(k))throw Error('Unknown argument: '+k)
 const action=args.action??'group'
 if(action!=='group'&&action!=='ungroup')throw Error('action must be "group" or "ungroup".')
 const elementIds=args.elementIds
 if(!Array.isArray(elementIds)||!elementIds.length||elementIds.length>200||!elementIds.every(isId))throw Error('Send 1–200 valid elementIds.')
 if(args.groupId!=null&&!isId(args.groupId))throw Error('Invalid groupId.')
 if(args.label!=null&&(typeof args.label!=='string'||args.label.length>200))throw Error('Invalid label.')
 const padding=args.padding??40
 if(!isNum(padding,10,200))throw Error('padding must be 10–200.')
 let preset=null
 if(args.preset!=null){
  if(action!=='group')throw Error('preset is only valid for action="group".')
  const resolved=resolveGroupPreset(args.preset)
  if(!resolved)throw Error(`Unknown group preset "${args.preset}". Use search_icons with kind="group".`)
  preset=resolved.preset
 }
 const groupId=args.groupId||(action==='group'?'grp-'+crypto.randomUUID().slice(0,12):null)
 const containerId=preset?'cc-'+crypto.randomUUID().slice(0,12):null
 return {action,elementIds:[...new Set(elementIds)],groupId,preset,label:args.label??null,padding,containerId}
}

export function validateImportDrawio(args){
 if(!args||typeof args!=='object')throw Error('Arguments object required.')
 for(const k of Object.keys(args))if(!['xml','pageIndex','append'].includes(k))throw Error('Unknown argument: '+k)
 const xml=args.xml
 if(typeof xml!=='string'||xml.trim().length<10||xml.length>1500000)throw Error('Provide valid draw.io XML under 1.5 MB.')
 if(/<!DOCTYPE/i.test(xml))throw Error('DOCTYPE declarations are not allowed.')
 if(!/<(mxfile|mxGraphModel|mxCell)\b/i.test(xml))throw Error('XML does not appear to be a draw.io diagram.')
 const pageIndex=args.pageIndex??0
 if(!Number.isInteger(pageIndex)||pageIndex<0||pageIndex>50)throw Error('pageIndex must be an integer 0–50.')
 const append=args.append??true
 return {xml,pageIndex,append:Boolean(append)}
}

const secret=()=>crypto.randomUUID()+crypto.randomUUID()
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}})

async function readJsonBody(req,maxBytes){
 const reader=req.body?.getReader()
 if(!reader)throw Error('Empty body')
 const decoder=new TextDecoder()
 let body='',bytes=0
 while(true){
  const {done,value}=await reader.read()
  if(done)break
  if((bytes+=value.length)>maxBytes)throw Object.assign(Error('Request too large'),{status:413})
  body+=decoder.decode(value,{stream:true})
 }
 return JSON.parse(body+decoder.decode())
}

export async function routeAI(req,env,url){
 const origin=req.headers.get('Origin')
 if(origin&&origin!==url.origin)return json('Forbidden',403)
 const ns=env.AI_BOARDS
 if(url.pathname==='/api/ai'){
  if(req.method!=='POST'||origin!==url.origin)return json('Forbidden',403)
  if(!(await env.ROOM_CREATION.limit({key:'ai:'+(req.headers.get('CF-Connecting-IP')||'local')})).success)return json('Try again in one minute',429)
  const id=ns.newUniqueId()
  const created=await ns.get(id).fetch('https://internal/create',{method:'POST'})
  return json({...await created.json(),id:id.toString()})
 }
 const match=url.pathname.match(/^\/(mcp|api\/ai)\/([a-f0-9]{64})(\/response)?$/)
 if(!match||(match[3]&&match[1]!=='api/ai'))return json('Missing',404)
 let id
 try{id=ns.idFromString(match[2])}catch{return json('Missing',404)}
 return ns.get(id).fetch(new Request('https://internal/'+match[1]+(match[3]||'')+url.search,req))
}

export class BoardQueue{
 constructor(ctx){
  this.db=ctx.storage
  this.pendingRpc=new Map()
  this.waiters=new Map()
  this.rpcTimeoutMs=12000
 }
 async alarm(){
  for(const w of this.waiters.values()){clearTimeout(w.timer);w.reject(Error('Connection ended'))}
  this.waiters.clear()
  this.pendingRpc.clear()
  await this.db.deleteAll()
 }
 async enqueueOp(opPayload,elementDelta=1){
  const payloadBytes=JSON.stringify(opPayload).length
  return this.db.transaction(async tx=>{
   const current=await tx.get('session')
   if(!current||Date.now()>=current.expires)return {expired:true}
   const {seq=0,count=0,bytes=0}=current
   if(count+elementDelta>5000||bytes+payloadBytes>5000000)return {limit:true}
   const nextSeq=seq+1
   const entry={seq:nextSeq,...opPayload}
   await tx.put('batch-'+String(nextSeq).padStart(4,'0'),entry)
   await tx.put('session',{...current,seq:nextSeq,count:count+elementDelta,bytes:bytes+payloadBytes})
   return {seq:nextSeq,entry}
  })
 }
 requestBrowser(type,params={}){
  const reqId=crypto.randomUUID()
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{
    this.pendingRpc.delete(reqId)
    this.waiters.delete(reqId)
    reject(Error('Whiteboard tab did not respond in time. Keep the connected CloudCanvas whiteboard open in your browser and retry.'))
   },this.rpcTimeoutMs)
   this.pendingRpc.set(reqId,{reqId,type,params,createdAt:Date.now()})
   this.waiters.set(reqId,{resolve,reject,timer})
  })
 }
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
  const owner=url.pathname==='/api/ai'||url.pathname==='/api/ai/response'
  if(req.headers.get('Authorization')!=='Bearer '+(owner?s.owner:s.token))return json('Unauthorized',401)
  if(owner&&req.method==='DELETE'){
   for(const w of this.waiters.values()){clearTimeout(w.timer);w.reject(Error('Connection ended'))}
   this.waiters.clear()
   this.pendingRpc.clear()
   await db.deleteAll()
   return json(true)
  }
  if(url.pathname==='/api/ai/response'&&req.method==='POST'){
   let body
   try{body=await readJsonBody(req,4000000)}catch(e){return json(e.message,e.status||400)}
   const waiter=this.waiters.get(body?.reqId)
   this.pendingRpc.delete(body?.reqId)
   if(waiter){
    clearTimeout(waiter.timer)
    this.waiters.delete(body.reqId)
    if(body.ok)waiter.resolve(body.data)
    else waiter.reject(Error(body.error||'Whiteboard failed to complete request.'))
   }
   return json({accepted:Boolean(waiter)})
  }
  if(url.pathname==='/api/ai'&&req.method==='PUT'){
   let state
   try{state=await readJsonBody(req,1500000)}catch(e){return json(e.message,e.status||400)}
   const snapshot={
    mode:modes.includes(state?.mode)?state.mode:'Personal',
    font:fonts.includes(state?.font)?state.font:'Inter',
    dark:Boolean(state?.dark),
    viewportCenter:{x:Number(state?.viewportCenter?.x)||0,y:Number(state?.viewportCenter?.y)||0},
    appliedSeq:Number(state?.appliedSeq)||0,
    elements:Array.isArray(state?.elements)?state.elements.slice(0,2000):[],
    syncedAt:Date.now()
   }
   await db.put('boardState',snapshot)
   return json({ok:true,syncedAt:snapshot.syncedAt})
  }
  const entries=async after=>[...(await db.list({prefix:'batch-',startAfter:'batch-'+String(after).padStart(4,'0')})).values()]
  if(url.pathname==='/api/ai'){
   const after=Number(url.searchParams.get('after'))||0
   const ops=await entries(after)
   if(url.searchParams.get('v')==='2'){
    const now=Date.now()
    for(const [k,v] of this.pendingRpc)if(now-v.createdAt>this.rpcTimeoutMs+5000)this.pendingRpc.delete(k)
    return json({ops,requests:[...this.pendingRpc.values()]})
   }
   return json(ops)
  }
  if(req.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}})
  const version=req.headers.get('MCP-Protocol-Version')
  if(version&&!versions.includes(version))return json('Unsupported protocol',400)
  let msg
  try{
   msg=await readJsonBody(req,2500000)
  }catch(e){
   if(e.status===413)return json('Request too large',413)
   return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)
  }
  const id=msg?.id??null
  const fail=(code,message)=>json({jsonrpc:'2.0',id,error:{code,message}})
  const ok=result=>json({jsonrpc:'2.0',id,result})
  if(msg?.jsonrpc!=='2.0'||typeof msg.method!=='string')return fail(-32600,'Invalid request')
  if(id===null)return new Response(null,{status:202})
  const p=msg.params
  if(msg.method==='initialize')return ok({protocolVersion:versions.includes(p?.protocolVersion)?p.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'CloudCanvas',version:'2.0.0'}})
  if(msg.method==='ping')return ok({})
  if(msg.method==='tools/list')return ok({tools})
  if(msg.method!=='tools/call')return fail(-32601,'Method not found')
  const result=(text,isError=false)=>ok({content:[{type:'text',text}],isError})
  const toolName=p?.name
  const args=p?.arguments||{}

  if(toolName==='search_icons'){
   const data=searchIcons({
    query:args.query,
    provider:args.provider||'all',
    kind:args.kind||'all',
    limit:args.limit||25
   })
   return result(JSON.stringify(data))
  }

  if(toolName==='get_board'){
   const state=await db.get('boardState')
   const current=await db.get('session')
   if(!state){
    return result(JSON.stringify({
     connected:false,
     syncedAt:null,
     pendingOperations:current?.seq||0,
     message:'No board snapshot synced yet. Open the connected CloudCanvas whiteboard tab in your browser.'
    }))
   }
   const filterType=args.filterType||'all'
   const includeElements=args.includeElements!==false
   const filtered=filterType==='all'?state.elements:state.elements.filter(e=>e.type===filterType)
   const pendingOperations=Math.max(0,(current?.seq||0)-(state.appliedSeq||0))
   return result(JSON.stringify({
    connected:Date.now()-state.syncedAt<30000,
    syncedAt:new Date(state.syncedAt).toISOString(),
    mode:state.mode,
    font:state.font,
    dark:state.dark,
    viewportCenter:state.viewportCenter,
    pendingOperations,
    elementCount:filtered.length,
    ...(includeElements?{elements:filtered}:{})
   }))
  }

  if(toolName==='set_board_mode'){
   let spec
   try{spec=validateSetBoardMode(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'set_board_mode',...spec},1)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session operation limit reached.',true)
   const state=await db.get('boardState')
   if(state)await db.put('boardState',{...state,mode:spec.mode,font:spec.font})
   return result(JSON.stringify({seq:queued.seq,mode:spec.mode,font:spec.font,applyToExisting:spec.applyToExisting}))
  }

  if(toolName==='add_elements'){
   let spec
   try{spec=validateAddElements(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'add_elements',...spec},spec.elements.length)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session drawing limit reached.',true)
   return result(JSON.stringify({seq:queued.seq,count:spec.elements.length,ids:spec.elements.map(e=>e.id)}))
  }

  if(toolName==='update_elements'){
   let updates
   try{updates=validateUpdateElements(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'update_elements',updates},updates.length)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session operation limit reached.',true)
   return result(JSON.stringify({seq:queued.seq,updatedIds:updates.map(u=>u.id)}))
  }

  if(toolName==='delete_elements'){
   let ids
   try{ids=validateDeleteElements(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'delete_elements',ids},1)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session operation limit reached.',true)
   return result(JSON.stringify({seq:queued.seq,deletedIds:ids}))
  }

  if(toolName==='group_elements'){
   let spec
   try{spec=validateGroupElements(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'group_elements',...spec},spec.containerId?3:1)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session operation limit reached.',true)
   return result(JSON.stringify({seq:queued.seq,action:spec.action,groupId:spec.groupId,containerId:spec.containerId}))
  }

  if(toolName==='import_drawio'){
   let spec
   try{spec=validateImportDrawio(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'import_drawio',...spec},10)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session operation limit reached.',true)
   return result(JSON.stringify({seq:queued.seq,pageIndex:spec.pageIndex,append:spec.append}))
  }

  if(toolName==='export_drawio'){
   try{
    const data=await this.requestBrowser('export_drawio',{})
    return result(data.xml)
   }catch(e){return result(e.message,true)}
  }

  if(toolName==='get_board_preview'){
   const format=args.format??'png'
   if(format!=='png'&&format!=='svg')return result('format must be "png" or "svg".',true)
   const maxWidth=args.maxWidth??1200
   if(!Number.isInteger(maxWidth)||maxWidth<200||maxWidth>2400)return result('maxWidth must be an integer 200–2400.',true)
   const padding=args.padding??20
   if(!Number.isInteger(padding)||padding<0||padding>100)return result('padding must be an integer 0–100.',true)
   const darkMode=Boolean(args.darkMode)
   try{
    const data=await this.requestBrowser('get_board_preview',{format,maxWidth,padding,darkMode})
    if(format==='svg')return result(data.svg)
    return ok({
     content:[
      {type:'image',data:data.base64,mimeType:'image/png'},
      {type:'text',text:JSON.stringify({width:data.width,height:data.height,elementCount:data.elementCount,mode:data.mode})}
     ],
     isError:false
    })
   }catch(e){return result(e.message,true)}
  }

  if(toolName==='list_drawings')return result(JSON.stringify(await entries(0)))

  if(toolName==='draw_diagram'){
   let elements
   try{elements=validate(args)}catch(e){return result(e.message,true)}
   const queued=await this.enqueueOp({op:'draw_diagram',elements},elements.length)
   if(queued.expired)return json('Connection ended',410)
   if(queued.limit)return result('Session drawing limit reached.',true)
   return result('Queued drawing '+queued.seq)
  }

  return fail(-32602,'Unknown tool')
 }
}
