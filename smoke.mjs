import assert from 'node:assert/strict'
import {room,secret} from './live.js'
const origin='http://127.0.0.1:8813'
const send=globalThis.fetch
for(const path of ['/','/whiteboard','/cloudformation-visualizer','/board.js']){
 const r=await send(origin+path)
 assert.equal(r.status,200)
 assert.equal(r.headers.get('www-authenticate'),null)
 await r.body.cancel()
 console.log('Public',path)
}
const home=await (await send(origin+'/')).text()
for(const [route,file,title] of [
 ['/whiteboard','/whiteboard.html','Canvas Whiteboard'],
 ['/cloudformation-visualizer','/visualizer.html','AWS CloudFormation Visualizer']
]){
 assert.ok(home.includes('href="'+route+'"'))
 const page=await send(origin+route,{redirect:'manual'})
 assert.equal(page.status,200)
 assert.ok((await page.text()).includes(title))
 for(const oldPath of [file,route+'/']){
  const legacy=await send(origin+oldPath+'?local=123',{redirect:'manual'})
  assert.equal(legacy.status,308)
  assert.equal(legacy.headers.get('location'),origin+route+'?local=123')
 }
}
let path,proof
globalThis.fetch=(url,opts)=>{
 path=url;proof=opts.headers['X-Room-Key']
 return send(origin+url,{...opts,headers:{...opts.headers,Origin:origin}})
}
const key=secret(),a=await room(key),b=await room(key),c=await room(secret())
const tag=await a.write({text:'room one'})
const first=path
await c.write({text:'room two'})
for(const method of ['GET','DELETE','PUT']){
 for(const header of [{},{'X-Room-Key':proof}]){
  assert.equal((await send(origin+first,{method,headers:{...header,Origin:origin}})).status,403)
 }
}
assert.equal((await b.read()).text,'room one')
assert.equal(await b.read(tag),null)
assert.ok(await b.write({text:'update'},tag))
assert.equal(await a.write({text:'stale'},tag),null)
await a.end()
await assert.rejects(()=>b.read(),/ended/)
assert.equal((await c.read()).text,'room two')
await c.end()
console.log('Room isolation and live editing passed')
