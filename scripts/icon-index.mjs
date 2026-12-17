import fs from 'node:fs'

function extract(provider){
 const raw=JSON.parse(fs.readFileSync(`dist/client/${provider}.json`,'utf8'))
 const seen=new Set()
 const items=[]
 for(const [name,group] of raw){
  if(provider==='aws'&&name.startsWith('Group '))continue
  const key=name.toLowerCase()
  if(seen.has(key))continue
  seen.add(key)
  items.push(group&&group!=='draw.io'?[name,group]:[name])
 }
 return items
}

const data={aws:extract('aws'),azure:extract('azure')}
const out='// Generated from dist/client/aws.json and dist/client/azure.json by scripts/icon-index.mjs\n'
 +'export const iconCatalog='+JSON.stringify(data)+'\n'
fs.writeFileSync('iconIndexData.js',out)
console.log('Generated iconIndexData.js:',data.aws.length,'AWS,',data.azure.length,'Azure,',out.length,'bytes')
