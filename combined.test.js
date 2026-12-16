import test from 'node:test'
import assert from 'node:assert/strict'
import {stackMap} from './intelligence.js'
import {combine} from './combined.js'
import {layout,renderGraph} from './network.js'

const infra={name:'infra.yml',src:`Resources:
  Shared: {Type: AWS::EC2::VPC}
  Subnet: {Type: AWS::EC2::Subnet, Properties: {VpcId: !Ref Shared}}
Outputs:
  Net:
    Value: !Ref Subnet
    Export: {Name: !Sub '${'$'}{AWS::StackName}-Subnet'}
`}
const app={name:'app.yml',src:`Parameters:
  Parent: {Type: String, Default: infra-stack}
Resources:
  Shared:
    Type: AWS::EC2::Instance
    Properties:
      SubnetId:
        Fn::ImportValue: !Sub '${'$'}{Parent}-Subnet'
Outputs:
  Server:
    Value: !GetAtt Shared.PrivateIp
    Export: {Name: ServerIP}
`}
const db={name:'db.yml',src:'Resources: {Shared: {Type: Custom::Demo, Properties: {IP: !ImportValue ServerIP}}}'}
test('three templates preserve repeated IDs and follow imports to network and GetAtt targets',()=>{
 const map=stackMap([app,infra,db])
 assert.equal(map.stacks[1].alias,'infra-stack')
 const {nodes,links}=combine(map)
 assert.equal(nodes.size,4)
 assert.equal(links.length,2)
 assert.equal(nodes.get('S1_Shared').subnet,'S2_Subnet')
 assert.equal(nodes.get('S1_Shared').vpc,'S2_Shared')
 assert.ok(nodes.get('S1_Shared').refs.has('S3_Shared'))
 assert.equal(nodes.get('S3_Shared').file,db)
 assert.equal(map.stacks[0].nodes.get('Shared').subnet,undefined)
 for(const mode of ['overview','network','dependencies']){
  const plan=layout(nodes,mode)
  plan.crossOnly=plan.combined=true
  assert.equal(plan.edges.length,3)
  assert.equal(renderGraph(plan,null,false,true).svg.match(/marker-end=/g).length,2)
 }
})
test('ambiguous and missing exports stay disconnected, manual aliases disambiguate',()=>{
 const copy={...infra}
 const map=stackMap([app,infra,copy])
 assert.equal(combine(map).links.length,0)
 assert.match(map.issues[0].message,/Ambiguous/)
 assert.equal(combine(stackMap([app])).links.length,0)
 assert.equal(combine(stackMap([app,infra,{...copy,stackName:'other'}])).links.length,1)
})
