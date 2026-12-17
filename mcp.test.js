import test from 'node:test'
import assert from 'node:assert/strict'
import {BoardQueue,validate,routeAI} from './mcp.js'

function fixture(){
 const db=new Map()
 db.put=(key,value)=>db.set(key,value)
 db.list=({prefix,startAfter})=>new Map([...db].filter(([k])=>k.startsWith(prefix)&&k>startAfter))
 db.setAlarm=t=>db.deadline=t
 db.deleteAll=()=>db.clear()
 db.transaction=fn=>fn(db)
 const queue=new BoardQueue({storage:db})
 const send=(path,token,body,method='POST')=>queue.fetch(new Request('https://internal/'+path,{
  headers:{Authorization:'Bearer '+token},method,body:JSON.stringify(body)
 }))
 return {db,send,queue}
}
const draw={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'draw_diagram',arguments:{elements:[{type:'ellipse',x:1,y:2}]}}}
test('MCP secrets cannot cross boards or revoke as agent',async()=>{
 const a=fixture(),b=fixture()
 const s=await (await a.send('create')).json()
 const other=await (await b.send('create')).json()
 assert.equal((await b.send('mcp',s.token,draw)).status,401)
 assert.equal((await a.send('api/ai',s.token,undefined,'DELETE')).status,401)
 assert.equal((await a.send('mcp',s.token,draw)).status,200)
 assert.equal((await (await b.send('api/ai',other.owner)).json()).length,0)
 assert.equal((await (await a.send('api/ai',s.owner)).json()).length,1)
 assert.equal((await (await a.send('api/ai?after=1',s.owner)).json()).length,0)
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
 assert.equal((await send('api/ai',s.owner)).status,410)
 await queue.alarm()
 assert.equal(db.size,0)
})
test('Only bounded primitives, text and connectors are accepted',()=>{
 const item={type:'arrow',x:1,y:2,endX:10,endY:30}
 validate({elements:[item]})
 for(const edit of [{type:'image'},{link:'url'},{stroke:'invalid'},{x:Infinity},{endY:null}]){
  assert.throws(()=>validate({elements:[{...item,...edit}]}))
 }
 assert.throws(()=>validate({elements:Array(81).fill(item)}))
})
test('Reject foreign browser origins before routing',async()=>{
 const url=new URL('https://app.example/api/ai')
 const req=new Request(url,{method:'POST',headers:{Origin:'https://other.example'}})
 assert.equal((await routeAI(req,{},url)).status,403)
})
