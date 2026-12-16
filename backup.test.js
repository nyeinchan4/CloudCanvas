import test from 'node:test'
import assert from 'node:assert/strict'
import {firstCatalog,updateCatalog,boardKeys} from './collections.js'
import {buildBackup,readBackup,restoredCatalog} from './backup.js'
import {upload,backups,download,validID} from './drive.js'

const catalog=updateCatalog(firstCatalog(),{type:'collection',name:'Engineering',icon:'☁️'})
const scene={elements:[{id:'e',fileId:'image'}],files:{image:{dataURL:'data:image/png;base64,AA=='}},mode:'Professional'}
function database(revision){
 const data={board:scene,collections:{...catalog,revision}}
 return {transaction(){return {objectStore(){return {get(key){
  const req={result:data[key]}
  queueMicrotask(()=>req.onsuccess())
  return req
 }}}}}}
}
test('a single snapshot restores collections, images and blank boards with fresh IDs',async()=>{
 const {name,body}=await buildBackup(database(1),catalog)
 assert.match(name,/\.cloudcanvas\.gz$/)
 const parsed=await readBackup(body)
 const {next,copies}=restoredCatalog(catalog,parsed)
 assert.equal(next.active,catalog.active)
 assert.equal(next.folders.length,4)
 assert.equal(next.folders.at(-1).name,'Engineering (restored 1)')
 assert.equal(new Set(boardKeys(next)).size,4)
 assert.deepEqual(copies[0][1],scene)
 assert.deepEqual(copies[1][1].elements,[])
 assert.equal(catalog.folders.length,2)
})
test('invalid archives and stale catalogs cannot be used',async()=>{
 await assert.rejects(readBackup(new Blob(['bad'])),/valid/)
 await assert.rejects(buildBackup(database(4),catalog),/another tab/)
})
test('Drive creates folder, uploads a dated file, checks size and lists backups',async t=>{
 const calls=[]
 const {name,body}=await buildBackup(database(1),catalog)
 const replies=[Response.json({files:[]}),Response.json({id:'dir',ownedByMe:true,shared:false}),new Response(null,{headers:{Location:'https://www.googleapis.com/upload/session'}}),Response.json({id:'saved',size:String(body.size)}),Response.json({files:[{name,id:'saved',ownedByMe:true,shared:false}]}),new Response(body)]
 t.mock.method(globalThis,'fetch',async(url,init)=>{calls.push({url,init});return replies.shift()})
 assert.equal(await upload('demo',{name,body}),'https://drive.google.com/drive/folders/dir')
 assert.deepEqual(JSON.parse(calls[2].init.body).parents,['dir'])
 assert.equal(calls[3].init.method,'PUT')
 assert.equal(calls[3].init.body,body)
 assert.equal((await backups('demo'))[0].name,name)
 assert.deepEqual((await readBackup(await download('demo','saved'))).catalog,catalog)
 assert.ok(calls.every(c=>c.init.headers.Authorization==='Bearer demo'))
})
test('Drive errors, mismatched sizes and unexpected upload origins stop the backup',async t=>{
 const data=await buildBackup(database(1),catalog)
 const directory=()=>Response.json({files:[{id:'dir',ownedByMe:true,shared:false}]})
 const replies=[Response.json({error:{message:'Denied'}},{status:403}),directory(),new Response(null,{headers:{Location:'https://example.com'}}),directory(),new Response(null,{headers:{Location:'https://www.googleapis.com/upload/session'}}),Response.json({id:'file',size:'0'})]
 t.mock.method(globalThis,'fetch',async()=>replies.shift())
 for(const msg of [/Denied/,/start/,/confirm/])await assert.rejects(upload('demo',data),msg)
 assert.ok(validID('1234-test.apps.googleusercontent.com'))
 assert.ok(!validID('secret'))
})

test('Sync Drive uses the site client unless a valid browser override exists',async t=>{
 const {driveClient,defaultClientID,authorize}=await import('./drive.js')
 assert.ok(validID(defaultClientID))
 assert.equal(driveClient(null),defaultClientID)
 assert.equal(driveClient('invalid'),defaultClientID)
 const custom='123-custom.apps.googleusercontent.com'
 assert.equal(driveClient(custom),custom)
 const previous=globalThis.window
 t.after(()=>{if(previous===undefined)delete globalThis.window;else globalThis.window=previous})
 globalThis.window={google:{accounts:{oauth2:{initTokenClient(opts){
  assert.equal(opts.client_id,defaultClientID)
  assert.equal(opts.scope,'https://www.googleapis.com/auth/drive.file')
  return {requestAccessToken(options){assert.equal(options.prompt,"select_account");opts.callback({access_token:'demo'})}}
 }}}}}
 assert.equal(await authorize(driveClient(null)),'demo')
})
test('Drive skips shared and foreign folders and archives across accounts',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const id=init.headers.Authorization.split(' ')[1]
  assert.match(new URL(url).searchParams.get('q'),/'me' in owners/)
  calls.push(id)
  return Response.json({files:[{id:'other',ownedByMe:false,shared:false},{id:'team',ownedByMe:true,shared:true},{id,ownedByMe:true,shared:false}]})
 })
 for(const user of ['first','second'])assert.deepEqual((await backups(user)).map(f=>f.id),[user])
 assert.deepEqual(calls,['first','second'])
})
