import test from 'node:test'
import assert from 'node:assert/strict'
import {firstCatalog,selected,updateCatalog,boardKeys} from './collections.js'

function setup(){
 return updateCatalog(firstCatalog(),{type:'collection',name:'Engineering',icon:'🏗️'})
}
test('existing browser board stays at its original key when creating a collection',()=>{
 const c=setup()
 assert.equal(c.folders[0].boards[0].id,'board')
 assert.equal(selected(c).name,'Engineering')
 assert.equal(new Set(boardKeys(c)).size,2)
 assert.equal(updateCatalog(c,{type:'select',folder:'home',id:'board'}).active,'board')
})
test('independent boards keep storage IDs through rename and move',()=>{
 const c=setup(),folder=selected(c).id
 const next=updateCatalog(c,{type:'board',name:'AWS',folder})
 const id=next.active
 const renamed=updateCatalog(next,{type:'rename',name:'Production',id,folder})
 assert.equal(selected(renamed).boards[1].name,'Production')
 const moved=updateCatalog(renamed,{type:'move',name:'Production',id,folder,destination:'home'})
 assert.equal(selected(moved).id,'home')
 assert.equal(moved.active,id)
 assert.deepEqual(boardKeys(moved).sort(),boardKeys(next).sort())
 assert.equal(selected(c).boards.length,1)
})
test('duplicate and blank names are rejected before changing the catalog',()=>{
 const c=setup()
 assert.throws(()=>updateCatalog(c,{type:'collection',name:' engineering '}),/already/)
 assert.throws(()=>updateCatalog(c,{type:'board',folder:'home',name:'  '}),/name/)
 assert.throws(()=>updateCatalog(c,{type:'move',id:c.active,folder:selected(c).id,destination:'home',name:'My whiteboard'}),/already/)
})
test('deleting a collection preserves other boards and a valid active board',()=>{
 const c=setup()
 const next=updateCatalog(c,{type:'deleteCollection',folder:selected(c).id})
 assert.deepEqual(boardKeys(next),['board'])
 assert.equal(next.active,'board')
 assert.throws(()=>updateCatalog(next,{type:'deleteCollection',folder:'home'}),/at least one/)
 const cleared=updateCatalog(next,{type:'deleteBoard',id:'board',folder:'home'})
 assert.ok(selected(cleared))
 assert.notEqual(cleared.active,'board')
})
