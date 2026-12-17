import {iconCatalog} from './iconIndexData.js'
import {styles as awsGroupStyles} from './awsGroups.js'

const favorites=[
 'EC2','Lambda','S3','RDS','VPC','ECS','EKS','DynamoDB','Cloudfront','Route 53','API Gateway','Elastic Load Balancing',
 'Virtual Machines','Virtual Machine','Virtual Networks','Kubernetes Services','Storage Accounts','SQL Database',
 'App Services','Application Gateways','Azure Firewall','Key Vaults','Load Balancers','Functions'
]
const rank=n=>favorites.findIndex(s=>s.toLowerCase()===n.toLowerCase())+1||999
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')

const aliases={
 aks:'kubernetes services',
 vm:'virtual machine',
 vnet:'virtual network',
 alb:'application load balancer',
 nlb:'network load balancer',
 elb:'load balanc',
 apim:'api management',
 acr:'container registr',
 sqs:'sqs',
 igw:'internet gateway',
 nat:'nat gateway',
 az:'availability zone',
 sg:'security group',
 asg:'auto scaling',
 cf:'cloudfront',
 r53:'route 53',
 ddb:'dynamodb',
 efs:'elastic file system',
 k8s:'kubernetes'
}

const allIcons=[]
for(const provider of ['aws','azure']){
 for(const [name,category='draw.io'] of iconCatalog[provider]){
  allIcons.push({
   kind:'icon',
   provider,
   name,
   category,
   id:provider+':'+name,
   norm:norm(name),
   terms:(name+' '+category+' '+provider).toLowerCase()
  })
 }
}
allIcons.sort((a,b)=>rank(a.name)-rank(b.name)||a.name.localeCompare(b.name))

const allGroups=awsGroupStyles.map(g=>({
 kind:'group',
 provider:'aws',
 name:g.name,
 label:g.label,
 preset:g.name,
 id:'aws-group:'+g.name,
 norm:norm(g.name),
 labelNorm:norm(g.label),
 terms:g.terms
}))

const iconByExact=new Map()
for(const item of allIcons){
 iconByExact.set(item.provider+':'+item.norm,item)
}
// Common shorthand aliases
const efsIcon=iconByExact.get('aws:elasticfilesystem')
if(efsIcon)iconByExact.set('aws:efs',efsIcon)

const groupByNorm=new Map()
for(const g of allGroups){
 groupByNorm.set(g.norm,g)
 if(!groupByNorm.has(g.labelNorm))groupByNorm.set(g.labelNorm,g)
}

export function searchIcons({query='',provider='all',kind='all',limit=25}={}){
 const max=Math.max(1,Math.min(100,Number(limit)||25))
 const rawTerm=String(query||'').trim().toLowerCase()
 const term=rawTerm.replace(/^(aws|azure)\s+/,'')
 const aliasTerm=Object.hasOwn(aliases,term)?aliases[term]:null
 const tokens=term?term.split(/\s+/).filter(Boolean):[]

 const pool=[]
 if(kind==='all'||kind==='group'){
  if(provider==='all'||provider==='aws')pool.push(...allGroups)
 }
 if(kind==='all'||kind==='icon'){
  for(const icon of allIcons){
   if(provider==='all'||icon.provider===provider)pool.push(icon)
  }
 }

 const matched=[]
 for(const item of pool){
  if(!term){
   matched.push({item,score:item.kind==='group'?1:2})
   continue
  }
  const lowerName=item.name.toLowerCase()
  let score=0
  if(lowerName===term||item.norm===norm(term))score=100
  else if(aliasTerm&&(lowerName===aliasTerm||item.terms.includes(aliasTerm)))score=90
  else if(lowerName.startsWith(term))score=80
  else if(item.terms.includes(term))score=60
  else if(tokens.length>1&&tokens.every(t=>item.terms.includes(t)))score=50
  if(score>0){
   if(item.kind==='icon'&&rank(item.name)<999)score+=5
   matched.push({item,score})
  }
 }

 matched.sort((a,b)=>b.score-a.score||rank(a.item.name)-rank(b.item.name)||a.item.name.localeCompare(b.item.name))
 return {
  total:matched.length,
  results:matched.slice(0,max).map(({item})=>item.kind==='group'
   ?{kind:'group',provider:item.provider,preset:item.preset,name:item.name,label:item.label,id:item.id}
   :{kind:'icon',provider:item.provider,name:item.name,category:item.category,id:item.id}
  )
 }
}

export function resolveIcon(name,provider){
 let p=provider?String(provider).toLowerCase():null
 let n=String(name||'').trim()
 if(n.includes(':')){
  const [prefix,...rest]=n.split(':')
  if(prefix==='aws'||prefix==='azure'){p=prefix;n=rest.join(':')}
 }
 const key=norm(n)
 if(!key)return null
 if(p){
  const exact=iconByExact.get(p+':'+key)
  if(exact)return exact
  const aliased=aliases[n.toLowerCase()]
  if(aliased){
   const byAlias=allIcons.find(i=>i.provider===p&&i.terms.includes(aliased))
   if(byAlias)return byAlias
  }
  return allIcons.find(i=>i.provider===p&&i.norm.includes(key))||null
 }
 return iconByExact.get('aws:'+key)||iconByExact.get('azure:'+key)||null
}

export function resolveGroupPreset(preset){
 const raw=String(preset||'').trim().replace(/^aws-group:/i,'')
 const key=norm(raw)
 if(!key)return null
 if(groupByNorm.has(key))return groupByNorm.get(key)
 const aliased=aliases[raw.toLowerCase()]
 if(aliased){
  const found=allGroups.find(g=>g.terms.includes(aliased))
  if(found)return found
 }
 return allGroups.find(g=>g.norm.includes(key)||g.terms.includes(raw.toLowerCase()))||null
}
