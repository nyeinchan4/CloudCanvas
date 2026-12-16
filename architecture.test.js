import test from 'node:test'
import assert from 'node:assert/strict'
import {stackMap} from './intelligence.js'
import {combine} from './combined.js'
import {architecture,renderArchitecture} from './architecture.js'
const files=[{name:'infra.yml',src:`Resources:
  Net: {Type: AWS::EC2::VPC}
  Private: {Type: AWS::EC2::Subnet, Properties: {VpcId: !Ref Net}}
Outputs:
  Subnet: {Value: !Ref Private, Export: {Name: SharedNet}}
`},{name:'app.yml',src:`Resources:
  Front: {Type: AWS::ElasticLoadBalancingV2::LoadBalancer, Properties: {Type: network}}
  Listener: {Type: AWS::ElasticLoadBalancingV2::Listener, Properties: {Protocol: TLS, Port: 443, LoadBalancerArn: !Ref Front, DefaultActions: [{TargetGroupArn: !Ref Group}]}}
  Group: {Type: AWS::ElasticLoadBalancingV2::TargetGroup}
  Worker: {Type: AWS::ECS::Service, Properties: {TaskDefinition: !Ref Task, LoadBalancers: [{TargetGroupArn: !Ref Group}], Subnets: [!ImportValue SharedNet]}}
  Task: {Type: AWS::ECS::TaskDefinition, Properties: {ContainerDefinitions: [{Environment: [{Value: !ImportValue DbHost}]}]}}
`},{name:'db.yml',src:`Resources:
  Db: {Type: AWS::RDS::DBInstance, Properties: {Engine: postgres}}
  Other: {Type: AWS::S3::Bucket}
Outputs:
  Host: {Value: !GetAtt Db.Endpoint.Address, Export: {Name: DbHost}}
`}]
test('architecture follows listener and task references across files without inventing an S3 connection',()=>{
 const {nodes}=combine(stackMap(files)),plan=architecture(nodes)
 assert.equal(plan.cards.length+plan.support.length,nodes.size)
 assert.deepEqual(plan.edges.map(e=>[e.from.n.logicalId,e.to.n.logicalId]),[['Front','Worker'],['Worker','Db']])
 for(const dark of [true,false]){
  const {svg}=renderArchitecture(plan,'S2_Worker',dark)
  for(const label of ['TLS 443','1 private subnet','PostgreSQL','data-node="S3_Db"','File 3'])assert.ok(svg.includes(label))
  assert.equal(svg.match(/marker-end=/g).length,2)
 }
})
test('network-only and supporting-only templates keep selectable resources',()=>{
 for(const src of [files[0].src,'Resources: {Logs: {Type: AWS::Logs::LogGroup}}']){
  const {nodes}=combine(stackMap([{name:'x',src}]))
  assert.equal(architecture(nodes).cards.length,nodes.size)
 }
})

import {parse} from './model.js'
import {drawio} from './export.js'
import {samples} from './samples.js'
test('single template has nested zone and subnet boundaries, movable shared services and editable export',async()=>{
 const nodes=parse(samples['infrastructure.yaml'])
 const plan=architecture(nodes)
 assert.equal(plan.items.filter(b=>b.kind==='zone').length,2)
 assert.equal(plan.visible.get('PublicSubnetAZ1').parent.parent.key,'MyVPC')
 assert.equal(plan.visible.get('AppASG').parent.kind,'lane')
 assert.equal(plan.visible.get('AppASG').placement,'2 private subnets')
 const moved=architecture(nodes,{AppASG:[8,4]})
 assert.equal(moved.visible.get('AppASG').x-plan.visible.get('AppASG').x,8)
 for(const b of moved.items)if(b.parent){
  assert.ok(b.x>=b.parent.x&&b.y>=b.parent.y&&b.x+b.w<=b.parent.x+b.parent.w&&b.y+b.h<=b.parent.y+b.parent.h)
 }
 const output=await drawio(moved,false,false,'AppASG',async()=> 'data:image/png,test')
 assert.match(output,/HTTP 80/)
 assert.equal(output.match(/vertex="1"/g).length,moved.items.length)
 assert.equal(output.match(/edge="1"/g).length,moved.edges.length)
})
test('architecture traces default routes and ignores other route destinations',()=>{
 const src=`Resources:
  Net: {Type: AWS::EC2::VPC}
  Sub: {Type: AWS::EC2::Subnet, Properties: {VpcId: !Ref Net}}
  Table: {Type: AWS::EC2::RouteTable, Properties: {VpcId: !Ref Net}}
  Association: {Type: AWS::EC2::SubnetRouteTableAssociation, Properties: {SubnetId: !Ref Sub, RouteTableId: !Ref Table}}
  Gateway: {Type: AWS::EC2::InternetGateway}
  Out: {Type: AWS::EC2::Route, Properties: {RouteTableId: !Ref Table, GatewayId: !Ref Gateway, DestinationCidrBlock: 0.0.0.0/0}}
`
 const plan=architecture(parse(src))
 assert.deepEqual(plan.edges.map(e=>[e.from.key,e.to.key]),[['Sub','Gateway']])
 assert.equal(architecture(parse(src.replace('0.0.0.0/0','10.0.0.0/16'))).edges.length,0)
})
