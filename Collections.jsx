import React,{useRef,useState} from 'react'
import {icons,selected,updateCatalog} from './collections.js'

const titles={collection:'New collection',editCollection:'Edit collection',board:'New board',rename:'Rename board',move:'Move board',deleteCollection:'Delete collection',deleteBoard:'Delete board'}
export function Collections({catalog,change}){
 const active=selected(catalog)
 const [folder,setFolder]=useState(active.id),[edit,setEdit]=useState(null),[error,warn]=useState(''),[busy,lock]=useState(false)
 const dialog=useRef()
 const current=catalog.folders.find(f=>f.id===folder)||active
 const board=active.boards.find(b=>b.id===catalog.active)
 const deleting=edit?.type.startsWith('delete')
 function start(type,f=current,b){
  warn('')
  setEdit({type,folder:f.id,id:b?.id,name:['board','collection'].includes(type)?'':b?.name||f.name,icon:type==='collection'?icons[0]:f.icon,destination:catalog.folders.find(v=>v!==f)?.id})
 }
 async function commit(action){
  if(busy)return
  lock(true);warn('')
  try{
   const next=updateCatalog(catalog,action)
   await change(next)
   setEdit(null)
   if(!['rename','editCollection'].includes(action.type))setFolder(selected(next).id)
   if(['select','board','collection','move'].includes(action.type))dialog.current.close()
  }catch(e){warn(e.message||'Unable to save. Export your board before retrying.')}
  finally{lock(false)}
 }
 const tool=(title,symbol,fn)=><button type="button" className="ccTiny" title={title} aria-label={title} onClick={fn}>{symbol}</button>
 return <>
 <button className="ccLibrary" title={active.name+' / '+board.name} aria-label="Collections" onClick={()=>{setEdit(null);setFolder(active.id);warn('');dialog.current.showModal()}}>
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" width="17" height="17"><path d="M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM2 10h20"/></svg>
 <span>Collections</span><span>{board.name}</span>⌄</button>
 <dialog className="ccFolders" ref={dialog} aria-label="Collections" onKeyDown={e=>e.stopPropagation()} onClick={e=>{if(e.target===dialog.current&&!busy)dialog.current.close()}}>
 <fieldset disabled={busy}>
 <div className="ccSection"><h2>{edit?titles[edit.type]:'Collections'}</h2>
 {!edit&&tool('New collection','+',()=>start('collection'))}
 {tool('Close collections','×',()=>dialog.current.close())}</div>
 {edit?<form onSubmit={e=>{e.preventDefault();commit(edit)}}>
 {deleting?<p>Delete “{edit.name}”{edit.type==='deleteCollection'?' and all '+current.boards.length+' boards inside it':''} from this browser? This cannot be undone.</p>:<>
 {edit.type==='move'&&<label>Destination<select value={edit.destination} onChange={e=>setEdit({...edit,destination:e.target.value})}>{catalog.folders.filter(f=>f.id!==edit.folder).map(f=><option key={f.id} value={f.id}>{f.icon} {f.name}</option>)}</select></label>}
 <label>{edit.id||edit.type==='board'?'Board name':'Collection name'}<input autoFocus maxLength={64} required value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/></label>
 {['collection','editCollection'].includes(edit.type)&&<><p>Collection icon</p><div className="ccEmoji">{icons.map(i=><button type="button" key={i} aria-pressed={edit.icon===i} onClick={()=>setEdit({...edit,icon:i})}>{i}</button>)}</div></>}
 </>}
 <div className="ccActions"><button type="button" onClick={()=>{setEdit(null);warn('')}}>Cancel</button><button className={deleting?'ccDanger':'ccPrimary'}>{deleting?'Delete':edit.type==='move'?'Move':['board','collection'].includes(edit.type)?'Create':'Save'}</button></div>
 </form>:<>
 <div className="ccList">{catalog.folders.map(f=><button key={f.id} aria-pressed={f===current} onClick={()=>{setFolder(f.id);warn('')}}><span>{f.icon}</span><span>{f.name}</span><small>{f.boards.length}</small></button>)}</div>
 <div className="ccActions"><button onClick={()=>start('editCollection')}>Edit collection</button>{catalog.folders.length>1&&<button onClick={()=>start('deleteCollection')}>Delete collection</button>}</div>
 <div className="ccSection"><h3>Boards</h3>{tool('New board','+',()=>start('board'))}</div>
 <div className="ccList">{current.boards.map(b=><div key={b.id}>
 <button aria-current={b.id===catalog.active?'page':undefined} onClick={()=>b.id===catalog.active?dialog.current.close():commit({type:'select',folder:current.id,id:b.id})}><span>▧</span><span>{b.name}</span></button>
 {tool('Rename '+b.name,'✎',()=>start('rename',current,b))}
 {catalog.folders.length>1&&tool('Move '+b.name,'↗',()=>start('move',current,b))}
 {tool('Delete '+b.name,'×',()=>start('deleteBoard',current,b))}
 </div>)}</div>
 <p>Saved in this browser. Share opens a copy of the current board only.</p>
 </>}
 {error&&<p role="alert">{error}</p>}
 </fieldset>
 </dialog></>
}
