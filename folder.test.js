import test from 'node:test'
import assert from 'node:assert/strict'
import {scan,readTemplate} from './folder.js'
const dir=(name,items)=>({kind:'directory',name,values:()=>items.values()})
const file=(name,source)=>({name,kind:'file',getFile:async()=>({name,size:10,text:async()=>source()})})
test('manual scan includes nested templates and updates additions and deletions',async()=>{
 const items=[file('a.YML'),file('notes.txt'),dir('dev',[file('a.YML'),file('x.yaml')]),dir('.git',[file('meta.json')]),dir('node_modules',[file('package.json')])]
 const root=dir('project',items)
 const first=await scan(root)
 assert.deepEqual(first.map(f=>f.path),['a.YML','dev/a.YML','dev/x.yaml'])
 items.shift();items.push(file('prod.json'))
 assert.deepEqual((await scan(root)).map(f=>f.path),['dev/a.YML','dev/x.yaml','prod.json'])
 await assert.rejects(readTemplate(undefined),/removed/)
})
test('explicit reload reads fresh bytes and retains previous valid diagram on error',async()=>{
 let src='Resources: {One: {Type: AWS::S3::Bucket}}'
 const [entry]=await scan(dir('folder',[file('file.yml',()=>src)]))
 const first=await readTemplate(entry)
 first.file.positions={network:{One:[12,25]}}
 src=src.replace('One','Two')
 assert.ok(first.nodes.has('One'))
 const next=await readTemplate(entry,first.file)
 assert.ok(next.nodes.has('Two'))
 assert.deepEqual(next.file.positions,first.file.positions)
 src='Resources: ['
 await assert.rejects(readTemplate(entry,next.file))
 assert.ok(next.nodes.has('Two'))
})
test('directory input fallback preserves relative paths',async()=>{
 const entries=await scan({files:[{webkitRelativePath:'root/sub/y.yml'},{webkitRelativePath:'root/readme.md'}]})
 assert.equal(entries.length,1);assert.equal(entries[0].path,'sub/y.yml')
})
