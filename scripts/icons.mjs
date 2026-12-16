import fs from 'node:fs'
import {renderToStaticMarkup} from 'react-dom/server'
import React from 'react'
import path from 'node:path'
import {inflateSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
// Arguments are package roots extracted from the pinned archives listed in README.
const [, , drawRoot,azureRoot]=process.argv
const dir='dist/client'
const azure=[],aws=[]
for(const [key,list,color] of [['aws4',aws,'#ff8500'],['azure',azure,'#0078d4']]){
 const data=JSON.parse(inflateSync(Buffer.from(JSON.parse(fs.readFileSync(drawRoot+'/resources/stencils/'+key+'.json')).data,'base64')))
 for(const n of Object.values(data)){
  let shapes=''
  for(const op of n.foreground){
   if(op.path)shapes+='<path d="'+op.path.map(([cmd,...args])=>cmd+args.join(' ')).join('')+'"/>'
   if(op.ellipse){const [x,y,w,h]=op.ellipse;shapes+='<ellipse cx="'+(x+w/2)+'" cy="'+(y+h/2)+'" rx="'+w/2+'" ry="'+h/2+'"/>'}
  }
  if(!shapes)continue
  let name=n.name.replaceAll('_',' ').replace(/\b\w/g,t=>t.toUpperCase()).replace(/\b(ec2|vpc|s3|rds|sns|sqs|eks|api|ecs|elb|iam|vpn|nat|aws|dns|kms|sql|vm|efs|cdn|ecr|db|dms)\b/gi,t=>t.toUpperCase())
  const c=key==='azure'?color:/database|rds|cache|dynamo|aurora/i.test(name)?'#4053d6':/vpc|gateway|load balanc|network|route 53|cloudfront/i.test(name)?'#8452cf':/storage|bucket|s3|efs|backup/i.test(name)?'#348333':/iam|security|firewall|secret/i.test(name)?'#c6364a':/ec2|compute|lambda|container|instance|ecs|eks/i.test(name)?'#ea7900':'#334762'
  const scale=47/Math.max(n.width,n.height)
  list.push([name,'draw.io','<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="'+c+'"/><g fill="white" fill-rule="evenodd" transform="translate('+(32-scale*n.width/2)+' '+(32-scale*n.height/2)+') scale('+scale+')">'+shapes+'</g></svg>'])
 }
}
const seen=new Set()
for(const file of fs.readdirSync(azureRoot+'/dist/components',{recursive:true})){
 if(!file.endsWith('.js')||!file.includes('icon-service-'))continue
 const name=file.split('icon-service-')[1].slice(0,-3).replaceAll('-',' ')
 if(seen.has(name))continue
 seen.add(name)
 const mod=await import(pathToFileURL(path.resolve(azureRoot,'dist/components',file)))
 const Icon=Object.values(mod).find(x=>typeof x==='function')
 if(Icon)azure.push([name,file.split('/')[0],renderToStaticMarkup(React.createElement(Icon,{size:64,xmlns:'http://www.w3.org/2000/svg',viewBox:'0 0 18 18'}))])
}
for(const [provider,items] of Object.entries({aws,azure})){
 for(const row of items)if(row[2].includes('xlink:')&&!row[2].includes('xmlns:xlink'))row[2]=row[2].replace('<svg ','<svg xmlns:xlink="http://www.w3.org/1999/xlink" ')
 console.log(provider,items.length)
 fs.writeFileSync(dir+'/'+provider+'.json',JSON.stringify(items))
}
