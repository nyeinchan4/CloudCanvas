import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parse} from './model.js'
import {samples} from './samples.js'
test('YAML deduplication, source, properties and reverse references',()=>{
 const ns=parse(samples['infrastructure.yaml'])
 assert.equal(ns.size,17)
 const asg=ns.get('AppASG')
 assert.equal(asg.deps.size,4)
 assert.match(asg.props,/!GetAtt WebLaunchTemplate/)
 assert.ok(ns.get('PrivateSubnetAZ1').refs.has('AppASG'))
 assert.ok(!asg.code.includes('DBInstance'))
})
test('JSON GetAtt, Ref, DependsOn and Sub',()=>{
 const resources={A:{Type:'Custom::Example',DependsOn:['B'],Properties:{one:{Ref:'C'},two:{'Fn::GetAtt':['D','Arn']},three:{'Fn::Sub':'${E.Arn}/${AWS::Region}'}}}}
 for(const k of 'BCDE')resources[k]={Type:'AWS::S3::Bucket'}
 assert.deepEqual([...parse(JSON.stringify({Resources:resources})).get('A').deps],Array.from('BCDE'))
})
test('unusable input',()=>{
 for(const src of ['Resources: {}','Resources: [','Resources: {NoType: {}}','Resources: {A: {Type: "<bad>"}}'])assert.throws(()=>parse(src))
})
test('all examples load',()=>Object.values(samples).forEach(src=>assert.ok(parse(src).size)))
import {layout,renderGraph} from './network.js'
test('network containment, shared placement, and membership',()=>{
 const ns=parse(samples['infrastructure.yaml'])
 assert.equal(ns.get('AppASG').vpc,'MyVPC')
 assert.equal(ns.get('AppASG').subnet,undefined)
 assert.equal(ns.get('DBInstance').vpc,'MyVPC')
 assert.equal(ns.get('InternetGateway').vpc,'MyVPC')
 const g=layout(ns,'network')
 assert.equal(g.items.filter(i=>i.kind==='zone').length,2)
 assert.equal(g.items.filter(i=>i.n).length,17)
 assert.equal(g.edges.length,24)
})
test('nested intrinsics, substitutions, parameters and imports',()=>{
 const ns=parse(`Parameters:
  Env: {Type: String}
Resources:
  A: {Type: 'AWS::S3::Bucket'}
  B:
    Type: Custom::Test
    Properties:
      Id: !If [Enabled, !Join ['-', [!Ref A, !Ref Env]], !Ref 'AWS::NoValue']
      Label: !Sub ['value-${'\u0024'}{A}', {A: text}]
      Other: !ImportValue NetworkSubnet`)
 assert.equal(ns.get('B').links.length,1)
 assert.equal(ns.get('B').links[0].via,'If → Join → Ref')
 assert.deepEqual(ns.get('B').external.map(x=>x.kind),['Parameter','Stack import'])
})
test('single subnet, movement propagates, SVG escapes label',()=>{
 const ns=parse(samples['vpc-ec2-rds.yaml'].replace('VpcId:',"AvailabilityZone: 'A & B'\n      VpcId:"))
 const a=layout(ns,'network'),b=layout(ns,'network',{AppSubnet:[24,15]})
 const get=g=>g.items.find(i=>i.key==='WebServer')
 assert.equal(get(a).parent.key,'AppSubnet')
 assert.equal(get(b).x-get(a).x,24)
 assert.match(renderGraph(b,'WebServer',false,false).svg,/A &amp; B/)
})
test('cyclic JSON dependencies terminate and both modes include every resource',()=>{
 const ns=parse('{"Resources":{"Left":{"Type":"Custom::Thing","DependsOn":"Right"},"Right":{"Type":"Custom::Thing","DependsOn":"Left"}}}')
 for(const m of ['network','dependencies'])assert.equal(layout(ns,m).edges.length,2)
})
import {drawio} from './export.js'
test('editable draw.io vertices, containment, and selected edge export',async()=>{
 const ns=parse(samples['infrastructure.yaml']),g=layout(ns,'network')
 const encode=async s=>{assert.match(s,/^data:image\/svg\+xml;base64,/);return 'data:image/png,placeholder'}
 const xml=await drawio(g,false,false,'AppASG',encode)
 assert.equal(xml.match(/vertex="1"/g).length,g.items.length)
 assert.equal(xml.match(/edge="1"/g).length,24)
 assert.equal(xml.match(/image=data:image/g).length,17)
 assert.match(xml,/Regional &amp; unassigned/)
 assert.equal((await drawio(g,true,true,'AppASG',encode)).match(/edge="1"/g).length,4)
})
test('separate VPCs with the same zone never merge',()=>{
 const ns=parse(`Resources:
  A: {Type: 'AWS::EC2::VPC'}
  B: {Type: 'AWS::EC2::VPC'}
  X: {Type: 'AWS::EC2::Subnet', Properties: {VpcId: !Ref A, AvailabilityZone: us-east-1a}}
  Y: {Type: 'AWS::EC2::Subnet', Properties: {VpcId: !Ref B, AvailabilityZone: us-east-1a}}`)
 const g=layout(ns,'network')
 assert.deepEqual(g.items.filter(i=>i.kind==='zone').map(i=>i.parent.key),['A','B'])
})

test('custom Overview includes each resource once and keeps template dependencies',()=>{
 const ns=parse('Resources:\n  Repo: {Type: AWS::ECR::Repository}\n  Job: {Type: AWS::ECS::TaskDefinition, DependsOn: Repo}')
 const plan=layout(ns,'overview')
 assert.deepEqual(plan.items.filter(b=>b.n).map(b=>b.key),['Repo','Job'])
 assert.equal(plan.edges.length,1)
 assert.match(renderGraph(plan,'Job',true,true).svg,/Resource overview/)
})
test('wide VPC aligns subnet tiers with asymmetric NAT and shared services',()=>{
 const ref=Ref=>({Ref})
 const Resources={Vpc:{Type:'AWS::EC2::VPC'}}
 const add=(id,type,Properties)=>Resources[id]={Type:'AWS::EC2::'+type,Properties}
 for(const z of ['B','A'])for(const tier of ['Private','Public']){
  add(tier+z,'Subnet',{VpcId:ref('Vpc'),AvailabilityZone:z})
  add('Assoc'+tier+z,'SubnetRouteTableAssociation',{SubnetId:ref(tier+z)})
 }
 add('Nat','NatGateway',{SubnetId:ref('PublicA')})
 for(let i=0;i<15;i++)add('Endpoint'+i,'VPCEndpoint',{VpcId:ref('Vpc')})
 for(let i=0;i<3;i++)Resources['Repo'+i]={Type:'AWS::ECR::Repository'}
 const ns=parse(JSON.stringify({Resources}))
 for(const mode of ['overview','network']){
  const {items,w,h}=layout(ns,mode)
  assert.equal(new Set(items.filter(b=>b.n).map(b=>b.key)).size,28)
  for(const b of items)if(b.parent){
   assert.ok(b.x>=b.parent.x&&b.x+b.w<=b.parent.x+b.parent.w)
   assert.ok(b.y>=b.parent.y&&b.y+b.h<=b.parent.y+b.parent.h)
  }
  if(mode==='network'){
   const get=id=>items.find(b=>b.key===id)
   assert.equal(get('PrivateA').y,get('PrivateB').y)
   assert.ok(get('Endpoint0').x>get('PublicB').x)
   assert.ok(w>h)
  }
 }
})
