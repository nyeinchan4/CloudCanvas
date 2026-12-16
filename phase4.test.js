import test from 'node:test'
import assert from 'node:assert/strict'
import {parse} from './model.js'
import {analyze,stackMap} from './intelligence.js'
import {demo} from './demo.js'
const check=src=>analyze(parse(src))
test('multi-template example connects nested outputs and exports',()=>{
 const m=stackMap(demo)
 assert.deepEqual(m.edges.map(e=>[e.kind,e.from.i,e.to.i]),[['Nested',0,1],['Import',0,2]])
 assert.equal(m.issues.length,0)
 assert.ok(m.stacks.every(s=>!s.error&&!s.findings.length))
})
test('nested path disambiguation and missing child output',()=>{
 const root={...demo[0],path:'a/main.yml',src:demo[0].src.replace('https://example.org/','').replace('Storage.Outputs.BucketName','Storage.Outputs.Bad')}
 const m=stackMap([root,{...demo[1],path:'a/storage.yml'},{...demo[1],path:'b/storage.yml'}])
 assert.equal(m.edges[0].to.i,1)
 assert.deepEqual(m.issues.map(f=>f.message),['Missing child output','No matching local stack'])
})
test('ambiguous export and invalid files stay isolated',()=>{
 const m=stackMap([...demo,demo[2],{name:'bad.yaml',src:'Resources: ['}])
 assert.ok(m.stacks.at(-1).error)
 assert.equal(m.issues[0].message,'Ambiguous match')
 assert.equal(m.edges.length,1)
})
test('conditional and resource cycles plus missing output, map and condition references',()=>{
 const result=check(`Conditions:
  X: !Condition Y
  Y: !Condition X
Resources:
  A:
    Type: Custom::Alpha
    DependsOn: B
    Condition: Unknown
  B:
    Type: Custom::Beta
    Properties:
      Target: !Ref A
      Value: !FindInMap [UnknownMap, a, b]
Outputs:
  O: {Value: !GetAtt Missing.Arn}`)
 const msgs=result.findings.map(f=>f.message).join(' ')
 for(const term of ['Missing mapping','Missing condition','Missing reference','Circular dependency','Circular condition'])assert.ok(msgs.includes(term),msgs)
})
test('property schema catches nested types, unknown names and missing fields',()=>{
 const r=check(`Resources:
  SG:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GrouppName: x
      SecurityGroupIngress:
        - IpProtocol: tcp
          FromPort: nope
          ToPort: 22
          CidrIp: 10.0.0.0/8`)
 const messages=r.findings.map(f=>f.message).join(' ')
 for(const p of ['GroupDescription','GrouppName','FromPort'])assert.ok(messages.includes(p))
})
test('JSON conditional intrinsics skip static type checks and valid references are respected',()=>{
 const data={Parameters:{Limit:{Type:'Number'}},Resources:{Q:{Type:'AWS::SQS::Queue',Properties:{DelaySeconds:{Ref:'Limit'}}}}}
 assert.deepEqual(check(JSON.stringify(data)).findings,[])
})
test('SAM merges globals, exposes events and template sections',()=>{
 const s=check(demo[0].src)
 assert.equal(s.sam[0].props.Timeout,15)
 assert.equal(s.sam[0].events[0][1].Type,'Api')
 for(const key of ['Parameters','Conditions','Mappings','Outputs','Globals'])assert.equal(s.sections[key].length,1)
})
test('security findings identify resources without including sensitive properties',()=>{
 const data={Resources:{Database:{Type:'AWS::RDS::DBInstance',Properties:{MasterUserPassword:'sensitive-placeholder',PubliclyAccessible:true,StorageEncrypted:false}},Bucket:{Type:'AWS::S3::Bucket',Properties:{AccessControl:'PublicRead'}},Group:{Type:'AWS::EC2::SecurityGroup',Properties:{GroupDescription:'example',SecurityGroupIngress:[{IpProtocol:'tcp',FromPort:22,ToPort:22,CidrIpv6:'::/0'}]}},Policy:{Type:'AWS::IAM::Policy',Properties:{PolicyDocument:{Statement:[{Effect:'Allow',Action:'*',Resource:'*'}]}}}}}
 const issues=check(JSON.stringify(data)).findings.filter(f=>f.level==='Security')
 assert.equal(issues.length,6)
 assert.doesNotMatch(JSON.stringify(issues),/sensitive-placeholder/)
})
test('stack cycles across two statically named exports',()=>{
 const stack=(a,b)=>({name:a+'.yml',src:JSON.stringify({Resources:{Foo:{Type:'Custom::Test',Properties:{Bar:{'Fn::ImportValue':b}}}},Outputs:{Id:{Export:{Name:a},Value:'example'}}})})
 const m=stackMap([stack('A','B'),stack('B','A')])
 assert.equal(m.issues[0].kind,'Cycle')
})
import {relatedFiles} from './intelligence.js'
test('example, uploaded batches and opened folders remain separate',()=>{
 const demoFiles=demo.map(f=>({...f,batch:'example'}))
 const uploads=demo.map(f=>({...f,batch:'uploads'}))
 const folder=demo.map(f=>({...f,path:f.name}))
 const files=[...demoFiles,...uploads,...folder]
 assert.deepEqual(relatedFiles(files,uploads[0],folder),uploads)
 assert.deepEqual(relatedFiles(files,demoFiles[0],folder),demoFiles)
 assert.deepEqual(relatedFiles(files,folder[0],folder.slice(0,2)),folder.slice(0,2))
})
