import {parse} from './model.js'
const supported=path=>/\.ya?ml$|\.json$/i.test(path)&&!path.split('/').some(p=>p==='.git'||p==='node_modules')
export async function scan(root){
 const entries=[]
 async function walk(dir,prefix){
  for await(const h of dir.values()){
   const path=prefix+h.name
   if(h.kind==='directory'){
    if(!['.git','node_modules'].includes(h.name))await walk(h,path+'/')
   }else if(supported(path))entries.push({path,read:()=>h.getFile()})
  }
 }
 if(root.files){
  for(const file of root.files){
   const path=file.webkitRelativePath.split('/').slice(1).join('/')
   if(supported(path))entries.push({path,read:()=>file})
  }
 }else await walk(root,'')
 return entries.sort((a,b)=>a.path.localeCompare(b.path))
}
export async function readTemplate(entry,previous){
 if(!entry)throw Error('File removed or renamed. The last diagram is still visible.')
 const file=await entry.read()
 if(file.size>1000000)throw Error('File exceeds 1 MB.')
 const src=await file.text()
 const nodes=parse(src)
 return {file:{name:file.name,src,path:entry.path,positions:previous?.positions},nodes}
}
