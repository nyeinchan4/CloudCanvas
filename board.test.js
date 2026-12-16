import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read=name=>fs.readFileSync('dist/client/'+name,'utf8')
test('home links to both independent editors with a route home',()=>{
 for(const [file,href] of [['whiteboard.html','/whiteboard'],['visualizer.html','/cloudformation-visualizer']]){
  assert.ok(read('index.html').includes('href="'+href+'"'))
  assert.match(read(file),/<title>.*CloudCanvas/)
 }
 assert.match(read('whiteboard.html'),/Canvas Whiteboard/)
})
test('cloud icon sets contain self-contained service artwork',()=>{
 for(const [name,examples] of [['aws',['EC2','S3','RDS','Lambda']],['azure',['Virtual Machine','Kubernetes Services','SQL Database']]]){
  const icons=JSON.parse(read(name+'.json'))
  for(const service of examples)assert.ok(icons.some(([n])=>n===service))
  for(const [title,,svg] of icons){
   assert.ok(title)
   assert.match(svg,/^<svg .*<\/svg>$/s)
   assert.doesNotMatch(svg,/<script|<foreignObject|href="https?:| onload=/i)
  }
 }
})
test('all three professional fonts and the personal font are bundled',()=>{
 for(const f of ['roboto','open-sans','inter'])assert.equal(read('fonts/'+f+'.woff2').slice(0,4),'wOF2')
 assert.ok(fs.readdirSync('dist/client/fonts/Excalifont').some(n=>n.endsWith('.woff2')))
})

import {awsGroups,groupParts} from './awsGroups.js'
import {toDrawio} from './interchange.js'
const groups=awsGroups(JSON.parse(read('aws.json')).map(([name,,svg],id)=>({name,svg,id})))
test('AWS group palette starts with the 20 draw.io presets and retains three extra options',()=>{
 assert.equal(groups.length,23)
 assert.equal(new Set(groups.map(g=>g.id)).size,23)
 assert.deepEqual(groups.slice(0,4).map(g=>g.label),['AWS Cloud','AWS Cloud','Region','Availability Zone'])
 assert.equal(groups.slice(0,20).filter(g=>g.svg).length,16)
 assert.equal(groups[6].key,'mxgraph.aws4.group_vpc2')
 assert.equal(groups[7].fill,'#E6F6F7')
 assert.equal(groups[8].fill,'#F2F6E8')
 assert.equal(groups[19].border,'transparent')
 const [rect,badge,label]=groupParts(groups[5],240,140)
 assert.equal(rect.strokeStyle,'dashed')
 assert.equal(badge.x+badge.width/2,240)
 assert.equal(label.textAlign,'center')
 assert.equal(label.fontSize,12)
})
test('AWS presets export a single native cell for each editable group',()=>{
 for(const g of groups){
  const parts=groupParts(g,240,140).map((e,i)=>({...e,id:'p'+i,groupIds:['frame']}))
  const xml=toDrawio(parts,{})
  assert.ok(xml.includes(g.style))
  assert.equal(xml.match(/vertex="1"/g).length,1)
  assert.match(xml,/width="130" height="130"/)
  parts.at(-1).text='Updated & moved'
  assert.match(toDrawio(parts,{}),/Updated &amp; moved/)
 }
})
