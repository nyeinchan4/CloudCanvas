import test from 'node:test'
import assert from 'node:assert/strict'
import {parse} from './model.js'
import {layout} from './network.js'
import {samples} from './samples.js'
import {aws} from './aws.js'
import {router,overlaps} from './geometry.js'
import {historyStep,persist,restore,layoutKey,resourceAt} from './workspace.js'
const source=Object.values(samples)[0],nodes=parse(source)
test('collisions resolve for dropped and stale positions in each layout',()=>{
 for(const mode of ['dependencies','network']){
  const offsets=Object.fromEntries([...nodes.keys()].map(id=>[id,[-250,-200]]))
  const {items}=layout(nodes,mode,offsets)
  for(const a of items)for(const b of items)if(a!==b&&a.parent===b.parent)
   assert.ok(!overlaps(a,b,0),a.key+' and '+b.key)
 }
})
test('routes avoid intervening resource cards',()=>{
 const cards=[0,1,2].map(i=>({kind:'card',x:30+i*212,y:60,w:184,h:56,n:{}}))
 const path=router({w:700,h:180,items:cards})(cards[0],cards[2])
 assert.ok(path)
 const points=path.slice(1).split('L').map(v=>v.split(',').map(Number))
 for(let j=1;j<points.length;j++){
  let [x,y]=points[j-1],[a,b]=points[j]
  assert.ok(x===a||y===b)
  assert.ok(!overlaps({x:Math.min(x,a),y:Math.min(y,b),w:Math.abs(a-x),h:Math.abs(b-y)},cards[1],0))
 }
})
test('layouts reload for the same template without source or logical IDs in storage',()=>{
 const storage={setItem(k,v){this[k]=v},getItem(k){return this[k]}}
 const key=layoutKey({name:'internal.yml'},nodes)
 const positions={network:{S3Bucket:[80,0]}}
 persist(storage,key,positions,'network')
 assert.doesNotMatch(JSON.stringify(storage),/internal|S3Bucket|Resources/)
 const saved=restore(storage,layoutKey({name:'internal.yml'},parse(source)),nodes.keys())
 assert.equal(saved.mode,'network')
 const x=offsets=>layout(nodes,'network',offsets).items.find(b=>b.key==='S3Bucket').x
 assert.equal(x(saved.positions.network)-x({}),80)
 assert.equal(restore(storage,layoutKey({name:'other.yml'},nodes),nodes.keys()),null)
})
test('redo is invalidated by new changes',()=>{
 const f={}
 historyStep(f,'a',0)
 assert.equal(historyStep(f,'b',-1),'a')
 assert.equal(historyStep(f,'a',1),'b')
 historyStep(f,'b',-1);historyStep(f,'c',0)
 assert.equal(historyStep(f,'d',1),undefined)
})
test('cursor mapping selects complete resource blocks in YAML and JSON',()=>{
 assert.equal(resourceAt(nodes,source.indexOf('DesiredCapacity')),'AppASG')
 const text='{"Resources":{"Q":{"Type":"AWS::SQS::Queue"},"B":{"Type":"AWS::S3::Bucket"}}}'
 assert.equal(resourceAt(parse(text),text.indexOf('AWS::S3')),'B')
 assert.equal(resourceAt(nodes,0),undefined)
})
test('expanded icons resolve offline',()=>{
 for(const type of ['Batch::JobDefinition','Bedrock::Agent','Transfer::Server','Athena::WorkGroup','MSK::Cluster']){
  const icon=aws('AWS::'+type)
  assert.match(icon,/^data:image\/svg/)
  assert.notEqual(icon,aws('Custom::Other'))
 }
})
