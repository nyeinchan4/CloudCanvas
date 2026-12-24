import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import {toDrawio,inflatePage,fromCells,extractDrawioXml} from './interchange.js'
import {secret,room,snapshot,createRoomCredentials,parseShareHash,generateUsername} from './live.js'
import worker from './dist/server/index.js'
test('extractDrawioXml handles raw XML, AI markdown fences, URL-encoded draw.io clipboard, and ignores non-drawio pastes',()=>{
 const sample='<mxfile host="app.diagrams.net"><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'
 assert.equal(extractDrawioXml('<?xml version="1.0" encoding="UTF-8"?>\n'+sample),sample)
 assert.equal(extractDrawioXml('Here is your architecture diagram:\n```xml\n'+sample+'\n```\nLet me know if you want changes!'),sample)
 const model='<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'
 assert.equal(extractDrawioXml(model),model)
 assert.equal(extractDrawioXml(encodeURIComponent(model)),model)
 assert.equal(extractDrawioXml('<root><mxCell id="0"/><mxCell id="1" parent="0"/></root>'),model)
 assert.equal(extractDrawioXml('{"type":"excalidraw/clipboard","elements":[{"type":"text","text":"'+sample.replaceAll('"','\\"')+'"}]}'),null)
 assert.equal(extractDrawioXml('<!DOCTYPE foo><mxfile></mxfile>'),null)
 assert.equal(extractDrawioXml('Just some regular text mentioning <mxfile> without closing'),null)
 assert.equal(extractDrawioXml(''),null)
})
test('draw.io compression supports unicode and percent signs',async()=>{
 const xml='<mxGraphModel><root>25% မြန်မာ</root></mxGraphModel>'
 assert.equal(await inflatePage(deflateRawSync(encodeURIComponent(xml)).toString('base64')),xml)
})
test('editable groups, text, images and edges round trip through XML',()=>{
 const base={strokeColor:'#112233',strokeWidth:2,strokeStyle:'solid',angle:0,opacity:100,x:50,y:100,width:60,height:70,groupIds:['boundary'],backgroundColor:'transparent'}
 const xml=toDrawio([{...base,type:'rectangle',id:'a'},{...base,type:'text',id:'label',containerId:'a',text:'R&D <db>'},{...base,type:'image',id:'b',x:200,fileId:'picture'},{...base,type:'arrow',id:'c',points:[[0,0],[150,0]],startBinding:{elementId:'a'},endBinding:{elementId:'b'},endArrowhead:'arrow'}],{picture:{dataURL:'data:image/png;base64,AA=='}})
 const result=JSON.parse(execFileSync('python3',['-c','import sys,json,xml.etree.ElementTree as t; print(json.dumps([(e.attrib,e.find("mxGeometry").attrib) for e in t.fromstring(sys.stdin.read()).iter("mxCell") if e.find("mxGeometry") is not None]))'],{input:xml}))
 const {parts,files}=fromCells(result.map(([a,g])=>({getAttribute:k=>a[k],querySelector:()=>({getAttribute:k=>g[k],querySelectorAll:()=>[]})})))
 assert.equal(parts[0].label.text,'R&D <db>')
 assert.equal(parts[1].x,200)
 assert.equal(parts[0].groupIds[0],parts[1].groupIds[0])
 assert.equal(parts[2].end.id,parts[1].id)
 assert.equal(files[0].dataURL,'data:image/png;base64,AA==')
})
test('encrypted session handles stale revisions, unchanged polls and end',async t=>{
 let current=null,seq=0
 const ROOMS={
  async put(k,body,{onlyIf}){
   if(onlyIf.etagMatches!==current?.etag)return null
   current={etag:String(++seq),body:await new Response(body).arrayBuffer()}
   return current
  },
  async get(k,options){return current&&options.onlyIf?.etagDoesNotMatch===current.etag?{etag:current.etag}:current},
  async delete(){current=null}
 }
 t.mock.method(globalThis,'fetch',(path,opts)=>worker.fetch(new Request('https://example.org'+path,{...opts,headers:{...opts.headers,Origin:'https://example.org','Content-Length':String(opts.body?.size||0)}}),{ROOMS}))
 const key=secret(),a=await room(key),b=await room(key)
 const value=snapshot([{id:'secret-drawing',fileId:'logo'}],{logo:{id:'logo'},unused:{id:'unused'}})
 const tag=await a.write(value)
 assert.ok(tag)
 assert.ok(!Buffer.from(current.body).includes('secret-drawing'))
 assert.equal(await a.read(tag),null)
 assert.deepEqual(await b.read(),{...value,version:tag})
 assert.equal(value.files.unused,undefined)
 const next=await a.write({...value,elements:[]},tag)
 assert.ok(next)
 assert.equal(await b.write(value,tag),null)
 assert.equal((await b.read(tag)).version,next)
 await b.end()
 await assert.rejects(()=>a.read(),/ended/)
})

import {convertDiagram,diagramBounds} from './interchange.js'
test('diagramBounds computes bounding box and convertDiagram offsets both x and y',()=>{
 const parts=[
  {id:'vpc',type:'rectangle',x:100,y:200,width:300,height:180},
  {id:'ec2',type:'image',x:140,y:240,width:72,height:72},
  {id:'flow',type:'arrow',x:212,y:276,points:[[0,0],[220,-40]],start:{id:'ec2'}}
 ]
 const b=diagramBounds(parts)
 assert.deepEqual(b,{minX:100,minY:200,maxX:432,maxY:380,width:332,height:180})
 const placed=convertDiagram(parts,input=>input,50,-30)
 assert.equal(placed[0].x,150)
 assert.equal(placed[0].y,170)
 assert.equal(placed[1].x,190)
 assert.equal(placed[1].y,210)
 assert.equal(placed[2].x,262)
 assert.equal(placed[2].y,246)
 assert.equal(placed[2].startBinding.elementId,'ec2')
})
test('arrows attach to images after conversion without losing labels or other arrows',()=>{
 const parts=[{id:'service',type:'image',x:50},{id:'server',type:'rectangle',x:250,boundElements:[{type:'text',id:'name'}]},
  {id:'forward',startArrowhead:null,points:[[0,0],[140,0]],type:'arrow',x:70,start:{id:'service'},end:{id:'server'}},
  {id:'return',type:'arrow',x:210,start:{id:'server'},end:{id:'service'}},
  {id:'broken',type:'arrow',x:20,start:{id:'missing'}}]
 const result=convertDiagram(parts,(input,options)=>{
  assert.equal(options.regenerateIds,false)
  assert.ok(input.every(e=>!e.start&&!e.end))
  return input
 },80)
 const [image,rect,a,b,c]=result
 assert.equal(image.x,130)
 assert.deepEqual(image.boundElements.map(e=>e.id),['forward','return'])
 assert.deepEqual(rect.boundElements.map(e=>e.id),['name','forward','return'])
 assert.equal(a.startBinding.elementId,image.id)
 assert.equal(b.endBinding.elementId,image.id)
 assert.equal(a.endBinding.elementId,rect.id)
 assert.equal(c.startBinding,undefined)
 assert.match(toDrawio(result.slice(1),{}),/target="v0"/)
})
test('a room path alone does not grant read, update or delete access',async()=>{
 for(const method of ['GET','PUT','DELETE'])for(const key of ['','b'.repeat(64)]){
  const request=new Request('https://example.org/api/rooms/'+'a'.repeat(64),{method,headers:{'X-Room-Key':key,Origin:'https://example.org'}})
  assert.equal((await worker.fetch(request,{})).status,403)
 }
})

test('3-tier room roles enforce view-only, editor, and host-only delete plus E2EE frames and TTL expiry',async t=>{
 let current=null,seq=0
 const ROOMS={
  async put(k,body,{onlyIf,customMetadata}){
   if(onlyIf.etagMatches&&onlyIf.etagMatches!==current?.etag)return null
   if(onlyIf.etagDoesNotMatch==='*'&&current)return null
   current={etag:String(++seq),body:await new Response(body).arrayBuffer(),customMetadata}
   return current
  },
  async head(){return current?{etag:current.etag,customMetadata:current.customMetadata}:null},
  async get(k,options){return current&&options?.onlyIf?.etagDoesNotMatch===current.etag?{etag:current.etag,customMetadata:current.customMetadata}:current},
  async delete(){current=null}
 }
 t.mock.method(globalThis,'fetch',(path,opts)=>worker.fetch(new Request('https://example.org'+path,{...opts,headers:{...opts.headers,Origin:'https://example.org','Content-Length':String(opts.body?.size||0)}}),{ROOMS}))
 const creds=createRoomCredentials()
 assert.equal(parseShareHash('#live='+creds.editToken).mode,'edit')
 assert.equal(parseShareHash('#view='+creds.viewToken).mode,'view')
 assert.equal(parseShareHash('#live='+creds.encKey).legacy,true)

 const host=await room(creds.editToken,{ownerSecret:creds.ownerSecret})
 const editor=await room(creds.editToken)
 const viewer=await room(creds.viewToken,{mode:'view'})

 const tag=await host.write({elements:[{id:'a'}],files:{}},'new',{ttl:3600})
 assert.ok(tag)
 assert.ok(host.expiresAt>Date.now()+3500*1000)

 // E2EE WebSocket frame round-trip between host and viewer
 const enc=await host.encryptJson({pointer:{x:10,y:20},username:'Host'})
 assert.deepEqual(await viewer.decryptJson(enc),{pointer:{x:10,y:20},username:'Host'})

 // View-only can read, cannot write, cannot end
 assert.equal((await viewer.read()).elements[0].id,'a')
 await assert.rejects(()=>viewer.write({elements:[],files:{}},tag),/Permission denied/)
 await assert.rejects(()=>viewer.end(),/host/)

 // Editor can write, cannot end
 const tag2=await editor.write({elements:[{id:'b'}],files:{}},tag)
 assert.ok(tag2)
 assert.equal((await viewer.read()).elements[0].id,'b')
 await assert.rejects(()=>editor.end(),/host/)

 // Expired room returns 404 and deletes itself
 current.customMetadata={...current.customMetadata,expiresAt:String(Date.now()-1000)}
 await assert.rejects(()=>viewer.read(),/ended/)
 assert.equal(current,null)

 // Recreate and confirm host can end the room
 const tag3=await host.write({elements:[{id:'c'}],files:{}},'new',{ttl:86400})
 assert.ok(tag3)
 await host.end()
 assert.equal(current,null)
})

test('no-expire rooms omit expiresAt and generateUsername produces readable names',async t=>{
 let current=null,seq=0
 const ROOMS={
  async put(k,body,{onlyIf,customMetadata}){
   if(onlyIf.etagMatches&&onlyIf.etagMatches!==current?.etag)return null
   if(onlyIf.etagDoesNotMatch==='*'&&current)return null
   current={etag:String(++seq),body:await new Response(body).arrayBuffer(),customMetadata}
   return current
  },
  async head(){return current?{etag:current.etag,customMetadata:current.customMetadata}:null},
  async get(k,options){return current&&options?.onlyIf?.etagDoesNotMatch===current.etag?{etag:current.etag,customMetadata:current.customMetadata}:current},
  async delete(){current=null}
 }
 t.mock.method(globalThis,'fetch',(path,opts)=>worker.fetch(new Request('https://example.org'+path,{...opts,headers:{...opts.headers,Origin:'https://example.org','Content-Length':String(opts.body?.size||0)}}),{ROOMS}))
 const creds=createRoomCredentials()
 const host=await room(creds.editToken,{ownerSecret:creds.ownerSecret})
 const viewer=await room(creds.viewToken,{mode:'view'})
 const tag=await host.write({elements:[{id:'forever'}],files:{}},'new',{ttl:0})
 assert.ok(tag)
 assert.equal(host.expiresAt,null)
 assert.equal(current.customMetadata.expiresAt,undefined)
 const loaded=await viewer.read()
 assert.equal(loaded.elements[0].id,'forever')
 assert.equal(loaded.expiresAt,undefined)
 await host.end()
 assert.equal(current,null)

 const name=generateUsername()
 assert.match(name,/^[A-Z][a-z]+ [A-Z][a-z]+$/)
})
