import test from 'node:test'
import assert from 'node:assert/strict'
import {BoardQueue,validate,validateAddElements,validateImportDrawio,routeAI,tools} from './mcp.js'
import {searchIcons,resolveIcon,resolveGroupPreset} from './iconIndex.js'

function fixture(){
 const db=new Map()
 db.put=(key,value)=>db.set(key,value)
 db.list=({prefix,startAfter})=>new Map([...db].filter(([k])=>k.startsWith(prefix)&&k>startAfter))
 db.setAlarm=t=>db.deadline=t
 db.deleteAll=()=>db.clear()
 db.transaction=fn=>fn(db)
 const queue=new BoardQueue({storage:db})
 const send=(path,token,body,method='POST')=>queue.fetch(new Request('https://internal/'+path,{
  headers:token?{Authorization:'Bearer '+token}:{},
  method,
  ...(body!==undefined&&method!=='GET'&&method!=='DELETE'?{body:JSON.stringify(body)}:{})
 }))
 const callTool=(token,name,args={})=>send('mcp',token,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}).then(r=>r.json())
 return {db,send,queue,callTool}
}

const draw={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'draw_diagram',arguments:{elements:[{type:'ellipse',x:1,y:2}]}}}

test('MCP secrets cannot cross boards or revoke as agent',async()=>{
 const a=fixture(),b=fixture()
 const s=await (await a.send('create')).json()
 const other=await (await b.send('create')).json()
 assert.equal((await b.send('mcp',s.token,draw)).status,401)
 assert.equal((await a.send('api/ai',s.token,undefined,'DELETE')).status,401)
 assert.equal((await a.send('api/ai',s.token,{mode:'Professional'},'PUT')).status,401)
 assert.equal((await a.send('api/ai/response',s.token,{reqId:'x',ok:true})).status,401)
 assert.equal((await a.send('mcp',s.token,draw)).status,200)
 assert.equal((await (await b.send('api/ai',other.owner,undefined,'GET')).json()).length,0)
 assert.equal((await (await a.send('api/ai',s.owner,undefined,'GET')).json()).length,1)
 assert.equal((await (await a.send('api/ai?after=1',s.owner,undefined,'GET')).json()).length,0)
 await a.send('api/ai',s.owner,undefined,'DELETE')
 assert.equal((await a.send('mcp',s.token,draw)).status,410)
})

test('MCP hard expiry is 24h even if cleanup runs late',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1000})
 const {send,db,queue}=fixture()
 const s=await (await send('create')).json()
 assert.equal(db.deadline,86401000)
 t.mock.timers.tick(86399999)
 assert.equal((await send('mcp',s.token,draw)).status,200)
 t.mock.timers.tick(1)
 assert.equal((await send('mcp',s.token,draw)).status,410)
 assert.equal((await send('api/ai',s.owner,undefined,'GET')).status,410)
 await queue.alarm()
 assert.equal(db.size,0)
})

test('Only bounded primitives, text and connectors are accepted by legacy draw_diagram',()=>{
 const item={type:'arrow',x:1,y:2,endX:10,endY:30}
 validate({elements:[item]})
 for(const edit of [{type:'image'},{link:'url'},{stroke:'invalid'},{x:Infinity},{endY:null}]){
  assert.throws(()=>validate({elements:[{...item,...edit}]}))
 }
 assert.throws(()=>validate({elements:Array(81).fill(item)}))
})

test('Reject foreign browser origins and invalid subpaths before routing',async()=>{
 const url=new URL('https://app.example/api/ai')
 const req=new Request(url,{method:'POST',headers:{Origin:'https://other.example'}})
 assert.equal((await routeAI(req,{},url)).status,403)
 const badUrl=new URL('https://app.example/mcp/'+'a'.repeat(64)+'/response')
 assert.equal((await routeAI(new Request(badUrl,{method:'POST'}),{},badUrl)).status,404)
})

test('tools/list exposes all 10 upgraded MCP tools plus legacy tools',async()=>{
 const {send}=fixture()
 const s=await (await send('create')).json()
 const res=await (await send('mcp',s.token,{jsonrpc:'2.0',id:1,method:'tools/list'})).json()
 const names=res.result.tools.map(t=>t.name)
 for(const expected of [
  'get_board','set_board_mode','search_icons','add_elements','update_elements',
  'delete_elements','group_elements','import_drawio','export_drawio','get_board_preview',
  'draw_diagram','list_drawings'
 ]){
  assert.ok(names.includes(expected),'missing tool '+expected)
 }
 assert.equal(names.length,tools.length)
})

test('search_icons finds AWS services, Azure services, aliases, and AWS group presets',async()=>{
 const {send,callTool}=fixture()
 const s=await (await send('create')).json()

 const ec2=JSON.parse((await callTool(s.token,'search_icons',{query:'ec2',provider:'aws',kind:'icon'})).result.content[0].text)
 assert.ok(ec2.total>0)
 assert.equal(ec2.results[0].name,'EC2')
 assert.equal(ec2.results[0].provider,'aws')

 const aks=JSON.parse((await callTool(s.token,'search_icons',{query:'aks',provider:'azure',kind:'icon'})).result.content[0].text)
 assert.ok(aks.results.some(r=>r.name.includes('Kubernetes')))

 const groups=JSON.parse((await callTool(s.token,'search_icons',{query:'subnet',kind:'group'})).result.content[0].text)
 assert.ok(groups.results.some(r=>r.preset==='Public subnet'))
 assert.ok(groups.results.some(r=>r.preset==='Private subnet'))

 assert.equal(resolveIcon('aws:S3')?.name,'S3')
 assert.equal(resolveIcon('SQL Database','azure')?.provider,'azure')
 assert.equal(resolveGroupPreset('VPC')?.preset,'VPC')
 assert.ok(searchIcons({limit:10}).results.length===10)
})

test('get_board and set_board_mode sync live board state and mode switches',async()=>{
 const {send,callTool}=fixture()
 const s=await (await send('create')).json()

 const before=JSON.parse((await callTool(s.token,'get_board')).result.content[0].text)
 assert.equal(before.connected,false)

 const putRes=await send('api/ai',s.owner,{
  mode:'Personal',font:'Inter',dark:false,appliedSeq:0,
  viewportCenter:{x:400,y:300},
  elements:[
   {id:'n1',type:'image',x:100,y:100,width:72,height:72,service:'EC2',provider:'aws',text:'Web Server'},
   {id:'n2',type:'rectangle',x:300,y:100,width:180,height:90,text:'Notes'}
  ]
 },'PUT')
 assert.equal(putRes.status,200)

 const full=JSON.parse((await callTool(s.token,'get_board')).result.content[0].text)
 assert.equal(full.connected,true)
 assert.equal(full.mode,'Personal')
 assert.equal(full.elementCount,2)
 assert.equal(full.elements[0].service,'EC2')

 const filtered=JSON.parse((await callTool(s.token,'get_board',{filterType:'image'})).result.content[0].text)
 assert.equal(filtered.elementCount,1)
 assert.equal(filtered.elements[0].id,'n1')

 const modeRes=await callTool(s.token,'set_board_mode',{mode:'Professional',font:'Roboto',applyToExisting:true})
 assert.equal(modeRes.result.isError,false)
 const afterMode=JSON.parse((await callTool(s.token,'get_board',{includeElements:false})).result.content[0].text)
 assert.equal(afterMode.mode,'Professional')
 assert.equal(afterMode.font,'Roboto')
 assert.equal(afterMode.elements,undefined)
 assert.equal(afterMode.pendingOperations,1)

 const badMode=await callTool(s.token,'set_board_mode',{mode:'InvalidMode'})
 assert.equal(badMode.result.isError,true)
})

test('add_elements, update_elements, delete_elements, group_elements and import_drawio validate and queue cleanly',async()=>{
 const {send,callTool}=fixture()
 const s=await (await send('create')).json()

 const added=await callTool(s.token,'add_elements',{
  elements:[
   {id:'vpc-1',type:'group',preset:'VPC',x:0,y:0,width:600,height:400,text:'Prod VPC (10.0.0.0/16)'},
   {id:'alb-1',type:'icon',provider:'aws',icon:'Application Load Balancer',x:80,y:120,text:'Public ALB'},
   {id:'ec2-1',type:'icon',icon:'aws:EC2',x:320,y:120,text:'App Tier'},
   {id:'conn-1',type:'arrow',x:152,y:156,startId:'alb-1',endId:'ec2-1',text:'HTTPS'}
  ],
  scrollToContent:true
 })
 assert.equal(added.result.isError,false)
 const addedData=JSON.parse(added.result.content[0].text)
 assert.deepEqual(addedData.ids,['vpc-1','alb-1','ec2-1','conn-1'])

 const badIcon=await callTool(s.token,'add_elements',{elements:[{type:'icon',provider:'aws',icon:'NotARealServiceXYZ',x:0,y:0}]})
 assert.equal(badIcon.result.isError,true)
 assert.match(badIcon.result.content[0].text,/Unknown icon/)

 assert.throws(()=>validateAddElements({elements:[{id:'dup',type:'rectangle',x:0,y:0},{id:'dup',type:'ellipse',x:10,y:10}]}),/Duplicate/)
 assert.throws(()=>validateAddElements({elements:Array(201).fill({type:'rectangle',x:0,y:0})}),/1–200/)

 const upd=await callTool(s.token,'update_elements',{updates:[{id:'ec2-1',x:360,text:'App Server v2'}]})
 assert.equal(upd.result.isError,false)

 const grp=await callTool(s.token,'group_elements',{action:'group',elementIds:['alb-1','ec2-1'],preset:'Public subnet',label:'Public Subnet A'})
 assert.equal(grp.result.isError,false)
 const grpData=JSON.parse(grp.result.content[0].text)
 assert.ok(grpData.groupId)
 assert.ok(grpData.containerId)

 const ungrp=await callTool(s.token,'group_elements',{action:'ungroup',elementIds:['alb-1','ec2-1'],groupId:grpData.groupId})
 assert.equal(ungrp.result.isError,false)

 const del=await callTool(s.token,'delete_elements',{ids:['conn-1']})
 assert.equal(del.result.isError,false)

 const imp=await callTool(s.token,'import_drawio',{xml:'<mxfile><diagram name="Arch"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',append:true})
 assert.equal(imp.result.isError,false)

 assert.throws(()=>validateImportDrawio({xml:'<!DOCTYPE foo><mxfile></mxfile>'}),/DOCTYPE/)
 assert.throws(()=>validateImportDrawio({xml:'<html><body>nope</body></html>'}),/draw\.io/)

 const poll=await (await send('api/ai?after=0&v=2',s.owner,undefined,'GET')).json()
 assert.equal(poll.ops.length,6)
 assert.deepEqual(poll.ops.map(o=>o.op),['add_elements','update_elements','group_elements','group_elements','delete_elements','import_drawio'])
})

test('export_drawio and get_board_preview complete over browser RPC and time out cleanly when offline',async()=>{
 const {send,queue,callTool}=fixture()
 queue.rpcTimeoutMs=500
 const s=await (await send('create')).json()

 // 1. export_drawio RPC round-trip
 const exportPromise=callTool(s.token,'export_drawio')
 await new Promise(r=>setTimeout(r,10))
 const poll1=await (await send('api/ai?after=0&v=2',s.owner,undefined,'GET')).json()
 assert.equal(poll1.requests.length,1)
 assert.equal(poll1.requests[0].type,'export_drawio')
 const resp1=await send('api/ai/response',s.owner,{reqId:poll1.requests[0].reqId,ok:true,data:{xml:'<mxfile><diagram/></mxfile>'}})
 assert.equal((await resp1.json()).accepted,true)
 const exported=await exportPromise
 assert.equal(exported.result.isError,false)
 assert.equal(exported.result.content[0].text,'<mxfile><diagram/></mxfile>')

 // 2. get_board_preview PNG returns MCP image content block
 const previewPromise=callTool(s.token,'get_board_preview',{format:'png',maxWidth:800})
 await new Promise(r=>setTimeout(r,10))
 const poll2=await (await send('api/ai?after=0&v=2',s.owner,undefined,'GET')).json()
 assert.equal(poll2.requests.length,1)
 assert.equal(poll2.requests[0].type,'get_board_preview')
 await send('api/ai/response',s.owner,{
  reqId:poll2.requests[0].reqId,ok:true,
  data:{base64:'iVBORw0KGgo=',width:800,height:500,elementCount:4,mode:'Professional'}
 })
 const preview=await previewPromise
 assert.equal(preview.result.isError,false)
 assert.equal(preview.result.content[0].type,'image')
 assert.equal(preview.result.content[0].mimeType,'image/png')
 assert.equal(preview.result.content[0].data,'iVBORw0KGgo=')
 assert.equal(JSON.parse(preview.result.content[1].text).mode,'Professional')

 // 3. Timeout when browser tab is not open
 queue.rpcTimeoutMs=40
 const timedOut=await callTool(s.token,'export_drawio')
 assert.equal(timedOut.result.isError,true)
 assert.match(timedOut.result.content[0].text,/did not respond in time/)
})
