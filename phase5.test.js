import test from 'node:test'
import assert from 'node:assert/strict'
import {createDesign,addResource,generate,connect,disconnect,move,designGraph,removeResource,compare,valueOf,catalog} from './designer.js'
import {parse} from './model.js'
import {samples} from './samples.js'
import {demo} from './demo.js'
import {composePDF} from './pdf.js'
import {PDFDocument} from 'pdf-lib'
function vpc(){
 const d=createDesign()
 addResource(d,'Core','AWS::EC2::VPC',{CidrBlock:'10.0.0.0/16'},[40,80])
 addResource(d,'Web','AWS::EC2::Subnet',{CidrBlock:'10.0.1.0/24'},[310,80])
 return d
}
test('resource library, references, annotations and positions round trip',()=>{
 const d=vpc()
 assert.ok(catalog.length>1900)
 connect(d,'Web','Core','VpcId')
 d.notes.push({text:'Private tier',x:30,y:220});d.labels.Web='Web subnet'
 const src=generate(d)
 assert.match(src,/AWSTemplateFormatVersion: '2010-09-09'/)
 assert.deepEqual(createDesign(src),d)
 assert.ok(parse(src).get('Web').deps.has('Core'))
 assert.doesNotMatch(generate(d,false),/Private tier/)
 assert.deepEqual(compare(src,generate(d,false)),{resources:[],sections:[]})
})
test('existing YAML, intrinsics and sections survive generation',()=>{
 for(const src of [...Object.values(samples),...demo.map(f=>f.src)]){
  const d=createDesign(src)
  assert.deepEqual(compare(src,generate(d)),{resources:[],sections:[]})
 }
 assert.deepEqual(valueOf('!GetAtt Other.Outputs.Name'),{'Fn::GetAtt':['Other','Outputs.Name']})
})
test('manual dependencies support removal and prevent cycles and deleting referenced resources',()=>{
 const d=vpc()
 connect(d,'Web','Core')
 assert.throws(()=>connect(d,'Core','Web'),/circular/)
 assert.equal(d.doc.Resources.Core.DependsOn,undefined)
 assert.throws(()=>removeResource(d,'Core'),/references/)
 disconnect(d,'Web','Core');removeResource(d,'Core')
 assert.equal(parse(generate(d)).size,1)
})
test('property links cannot silently overwrite values',()=>{
 const d=vpc()
 assert.throws(()=>connect(d,'Web','Core','CidrBlock'),/existing property/)
 assert.equal(d.doc.Resources.Web.Properties.CidrBlock,'10.0.1.0/24')
 assert.throws(()=>addResource(d,'Core','AWS::S3::Bucket'),/unique/)
})
test('list references, collision resolution and independent studio markers',()=>{
 const d=vpc()
 addResource(d,'Group','AWS::RDS::DBSubnetGroup')
 connect(d,'Group','Web','SubnetIds')
 assert.deepEqual(d.doc.Resources.Group.Properties.SubnetIds,[{Ref:'Web'}])
 move(d,'Group',40,80)
 assert.notDeepEqual(d.coords.Group,d.coords.Core)
 d.notes=[{text:'<tag> & test',x:30,y:300}]
 const graph=designGraph(d,'Web',true)
 assert.match(graph.svg,/marker-end="url\(#studio-hot\)"/)
 assert.match(graph.svg,/&lt;tag&gt; &amp; test/)
})
test('semantic comparison handles JSON vs YAML, property order and added, deleted, modified',()=>{
 const d=vpc(),original=generate(d)
 delete d.doc.Resources.Web
 d.doc.Resources.Core.Properties.CidrBlock='10.1.0.0/16'
 addResource(d,'Files','AWS::S3::Bucket')
 const result=compare(original,JSON.stringify(d.doc))
 assert.deepEqual(result.resources.map(r=>r.status),['Modified','Deleted','Added'])
 assert.equal(result.resources[0].fields[0].path,'Properties.CidrBlock')
 assert.equal(compare('Resources: {A: {Type: Custom::Test, Properties: {Key: !Ref B}}}', '{"Resources":{"A":{"Properties":{"Key":{"Ref":"B"}},"Type":"Custom::Test"}}}').resources.length,0)
})
test('exported PDF is readable and contains a diagram page',async()=>{
 const bytes=await composePDF(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),'design.yaml',2,1)
 const doc=await PDFDocument.load(bytes)
 assert.equal(doc.getPageCount(),1)
 assert.equal(doc.getTitle(),'CloudCanvas | design.yaml')
})
