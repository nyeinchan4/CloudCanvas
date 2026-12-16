export const icons=['📁','🖼️','🧠','🏗️','🎨','🧩','☁️','🖥️','🚀','💡','📦','⭐']
export function firstCatalog(){
 return {revision:0,active:'board',folders:[{id:'home',name:'My boards',icon:icons[0],boards:[{id:'board',name:'My whiteboard'}]}]}
}
export const selected=c=>c.folders.find(f=>f.boards.some(b=>b.id===c.active))
export const boardKeys=c=>c.folders.flatMap(f=>f.boards.map(b=>b.id))
const blank=(name='Untitled board')=>({id:'board-'+crypto.randomUUID(),name})
export function updateCatalog(current,action){
 const c=structuredClone(current)
 const {type,id,folder,icon,destination}=action
 const f=c.folders.find(f=>f.id===folder)
 const b=f?.boards.find(b=>b.id===id)
 const name=action.name?.trim()
 const check=(list,except)=>{
  if(!name)throw Error('Enter a name.')
  if(list.some(item=>item.id!==except&&item.name.toLowerCase()===name.toLowerCase()))throw Error('That name is already in use.')
 }
 switch(type){
  case 'collection':{
   check(c.folders)
   const board=blank()
   c.folders.push({id:crypto.randomUUID(),name,icon,boards:[board]})
   c.active=board.id
   break
  }
  case 'editCollection':
   check(c.folders,f.id)
   Object.assign(f,{name,icon})
   break
  case 'deleteCollection':
   if(c.folders.length===1)throw Error('Keep at least one collection.')
   c.folders=c.folders.filter(item=>item!==f)
   break
  case 'board':{
   check(f.boards)
   const board=blank(name)
   f.boards.push(board)
   c.active=board.id
   break
  }
  case 'rename':
   check(f.boards,b.id)
   b.name=name
   break
  case 'move':{
   const target=c.folders.find(item=>item.id===destination)
   if(!target||target===f)throw Error('Choose a different collection.')
   check(target.boards)
   target.boards.push({...b,name})
   f.boards=f.boards.filter(item=>item!==b)
   if(!f.boards.length)f.boards.push(blank())
   c.active=b.id
   break
  }
  case 'deleteBoard':
   f.boards=f.boards.filter(item=>item!==b)
   if(!f.boards.length)f.boards.push(blank())
   break
  case 'select':
   c.active=b.id
   break
  default:throw Error('Unknown collection action.')
 }
 if(!selected(c))c.active=(c.folders.includes(f)?f:c.folders[0]).boards[0].id
 c.revision++
 return c
}
