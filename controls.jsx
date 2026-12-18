import React,{useEffect,useState,useRef} from 'react'
import {MainMenu,loadFromBlob,newElementWith,reconcileElements,restoreElements,serializeAsJSON,CaptureUpdateAction} from '@excalidraw/excalidraw'
import {room,secret,fingerprint,snapshot} from './live.js'
import {readPages,diagramBounds} from './interchange.js'

export function BoardMenu(){
 const Items=MainMenu.DefaultItems
 return <MainMenu>
  <Items.SearchMenu/><Items.Help/><Items.ClearCanvas/>
  <MainMenu.Separator/>
  <MainMenu.Group title="Excalidraw links"><Items.Socials/></MainMenu.Group>
  <MainMenu.Separator/><Items.ChangeCanvasBackground/>
 </MainMenu>
}

export async function readDrawioQueue(fileList,lookup){
 const entries=[]
 let multiPage=false
 for(const file of fileList){
  const pages=await readPages(file,lookup).catch(e=>{throw Error(file.name+': '+(e.message||'Could not read file'))})
  const base=file.name.replace(/\.(drawio|xml)$/i,'')
  if(pages.length>1)multiPage=true
  pages.forEach((page,i)=>{
   entries.push({
    key:file.name+'#'+i+'#'+entries.length,
    fileName:file.name,
    pageName:page.name,
    label:pages.length>1?base+' · '+page.name:base,
    load:page.load,
    selected:true
   })
  })
 }
 return {entries,multiPage}
}

export async function materializeEntries(entries){
 const items=[]
 for(const entry of entries){
  const {parts,files,simplified}=await entry.load().catch(e=>{throw Error(entry.label+': '+(e.message||'Could not load page'))})
  items.push({label:entry.label,parts,files,bounds:diagramBounds(parts),simplified})
 }
 return items
}

export function Controls({fileMenu,iconLookup,api,session,flush,notice,closeIcons,boardName,onPlaceDiagrams,onAutoPlaceDiagrams}){
 const [panel,open]=useState(session?.created?'live':''),[message,tell]=useState(''),[entries,setEntries]=useState([]),[busy,wait]=useState(false)
 const input=useRef()
 const exportRef=useRef()
 function exportExcalidraw(){
  const editor=api.current
  if(!editor)return
  const json=serializeAsJSON(editor.getSceneElements(),editor.getAppState(),editor.getFiles(),'local')
  const safe=(boardName||'Canvas-Whiteboard').replace(/[\\/:*?"<>|]+/g,'-').trim()||'Canvas-Whiteboard'
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}))
  a.download=safe+'.excalidraw'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  notice('Exported '+safe+'.excalidraw')
 }
 exportRef.current=exportExcalidraw
 React.useImperativeHandle(fileMenu,()=>which=>{
  if(which==='export')exportRef.current()
  else show(which)
 })
 useEffect(()=>{
  function shortcut(e){
   if(!(e.metaKey||e.ctrlKey)||e.altKey||document.querySelector('dialog[open]')||api.current?.getAppState().openDialog)return
   const key=e.key.toLowerCase()
   if((key==='o'&&!e.shiftKey)||(key==='s'&&!e.shiftKey)||(key==='e'&&e.shiftKey)){
    e.preventDefault();e.stopImmediatePropagation()
    api.current?.updateScene({appState:{openMenu:null}})
    if(key==='o')show('open')
    else exportRef.current()
   }
  }
  window.addEventListener('keydown',shortcut,true)
  return()=>window.removeEventListener('keydown',shortcut,true)
 },[])
 const [ended,end]=useState(false),dialog=useRef()
 useEffect(()=>{
  if(panel){dialog.current.showModal();closeIcons()}
  else dialog.current.close()
 },[panel])
 useEffect(()=>{
  if(!session||ended)return
  let tag=session.version,known=fingerprint(session.elements),stop=false,timer
  async function sync(){
   const editor=api.current
   try{
    if(!editor||editor.getAppState().isLoading)return
    const elements=editor.getSceneElementsIncludingDeleted()
    const sig=fingerprint(elements)
    if(sig!==known){
     notice('Syncing…')
     const next=await session.client.write(snapshot(elements,editor.getFiles()),tag)
     if(stop)return
     if(next){tag=next;known=sig;notice('Live · Synced');return}
    }
    const incoming=await session.client.read(tag)
    if(stop)return
    if(incoming){
     const remote=restoreElements(incoming.elements,null)
     const merged=reconcileElements(editor.getSceneElementsIncludingDeleted(),remote,editor.getAppState())
     editor.addFiles(Object.values(incoming.files).filter(f=>!editor.getFiles()[f.id]))
     editor.updateScene({elements:merged,captureUpdate:CaptureUpdateAction.NEVER})
     known=fingerprint(remote);tag=incoming.version
    }
    notice('Live · Synced')
   }catch(e){
    if(e.message.includes('ended')){end(true);notice('Session ended · Export a copy');return}
    notice(e.message.includes('8 MB')?'Too large · Export a copy':'Offline · Retrying…')
   }finally{if(!stop)timer=setTimeout(sync,document.hidden?4000:900)}
  }
  timer=setTimeout(sync,900)
  const guard=e=>{if(!ended&&api.current&&fingerprint(api.current.getSceneElementsIncludingDeleted())!==known){e.preventDefault();e.returnValue=true}}
  window.addEventListener('beforeunload',guard)
  return()=>{stop=true;clearTimeout(timer);window.removeEventListener('beforeunload',guard)}
 },[ended])
 function show(which){tell('');setEntries([]);open(which)}
 async function run(fn){
  wait(true);tell('')
  try{await fn()}catch(e){tell(e.message||'Could not complete the operation.')}finally{wait(false)}
 }
 function applyExcalidraw(added,files,state={}){
  const editor=api.current,current=editor.getSceneElementsIncludingDeleted()
  const ids=new Set(added.map(e=>e.id))
  const previous=current.filter(e=>!ids.has(e.id)).map(e=>e.isDeleted?e:newElementWith(e,{isDeleted:true}))
  if(files.length)editor.addFiles(files)
  editor.setActiveTool({type:'selection'})
  editor.updateScene({elements:[...previous,...added],appState:{...state,selectedElementIds:{},selectedGroupIds:{},fileHandle:null,openMenu:null},captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  if(added.length)editor.scrollToContent(added,{fitToContent:true,maxZoom:1})
 }
 async function loadFiles(fileList){
  setEntries([])
  const list=Array.from(fileList||[])
  if(!list.length)return
  const drawioFiles=list.filter(f=>/\.(drawio|xml)$/i.test(f.name))
  const otherFiles=list.filter(f=>!/\.(drawio|xml)$/i.test(f.name))
  if(drawioFiles.length&&otherFiles.length)throw Error('Select either draw.io/XML files or an Excalidraw file.')
  if(drawioFiles.length){
   const lookup=await iconLookup().catch(()=>null)
   const {entries:found,multiPage}=await readDrawioQueue(drawioFiles,lookup)
   if(multiPage){
    setEntries(found)
    return
   }
   const items=await materializeEntries(found)
   open('')
   onPlaceDiagrams(items)
   return
  }
  if(otherFiles.length>1)throw Error('Open one Excalidraw file at a time.')
  const editor=api.current
  const scene=await loadFromBlob(otherFiles[0],editor.getAppState(),editor.getSceneElementsIncludingDeleted())
  const {viewBackgroundColor,gridSize,gridModeEnabled}=scene.appState
  applyExcalidraw(scene.elements.filter(e=>!e.isDeleted),Object.values(scene.files||{}),{viewBackgroundColor,gridSize,gridModeEnabled})
  open('')
 }
 async function launchSelected(auto){
  const chosen=entries.filter(e=>e.selected)
  if(!chosen.length)throw Error('Select at least one page to import.')
  const items=await materializeEntries(chosen)
  open('')
  if(auto)onAutoPlaceDiagrams(items)
  else onPlaceDiagrams(items)
 }
 async function start(){
  const editor=api.current,token=secret(),client=await room(token)
  await flush()
  const version=await client.write(snapshot(editor.getSceneElements(),editor.getFiles()))
  if(!version)throw Error('Please retry creating the room')
  sessionStorage.setItem('new-room',token)
  history.replaceState(null,'',location.pathname+'#live='+token)
  location.reload()
 }
 const selectedCount=entries.filter(e=>e.selected).length
 return <>
 <button className="ccOutline" onClick={()=>show('open')} title="Import one or more draw.io / XML files or open an Excalidraw file">Import</button>
 <button className="ccOutline" onClick={exportExcalidraw} title="Export this board as an .excalidraw file">Export</button>
 <button className="ccOutline" onClick={()=>show('live')}>{session&&!ended?'● ':''}Share</button>
 <dialog ref={dialog} className="ccDialog" aria-labelledby="ccDialogTitle" onClose={()=>open('')} onCancel={e=>{if(busy)e.preventDefault()}} onKeyDown={e=>e.stopPropagation()}>
 <div className="ccRow"><b id="ccDialogTitle">{panel==='open'?'Import diagrams':'Share'}</b><button disabled={busy} aria-label="Close" onClick={()=>open('')}>✕</button></div>
 {panel==='open'?<>
 <p>Select one or multiple <strong>.drawio</strong> / <strong>.xml</strong> files to place onto this board, or open an <strong>.excalidraw</strong> file.</p>
 <p className="ccHint">Tip: You can also drag and drop .drawio or .xml files directly onto the whiteboard.</p>
 <input ref={input} type="file" multiple hidden accept=".drawio,.xml,.excalidraw,.json" onChange={e=>{
  const files=e.target.files
  if(files?.length)run(()=>loadFiles(files)).finally(()=>{e.target.value=''})
  else e.target.value=''
 }}/>
 <button className="ccPrimary" disabled={busy} onClick={()=>input.current.click()}>{busy?'Loading…':'Choose files'}</button>
 {entries.length>0&&<div className="ccPagePicker">
  <div className="ccRow ccPageHeader"><span>Select pages ({selectedCount}/{entries.length})</span><button type="button" disabled={busy} onClick={()=>setEntries(list=>list.map(item=>({...item,selected:selectedCount<list.length})))}>{selectedCount<entries.length?'Select all':'Clear all'}</button></div>
  <div className="ccPages">{entries.map(item=><label key={item.key} className="ccPageOption"><input type="checkbox" disabled={busy} checked={item.selected} onChange={e=>setEntries(list=>list.map(x=>x.key===item.key?{...x,selected:e.target.checked}:x))}/><span>{item.label}</span></label>)}</div>
  <div className="ccPageActions">
   <button className="ccPrimary" disabled={busy||!selectedCount} onClick={()=>run(()=>launchSelected(false))}>Place on whiteboard</button>
   <button disabled={busy||!selectedCount} onClick={()=>run(()=>launchSelected(true))}>Auto-place all</button>
  </div>
 </div>}
 </>:session?<>
 <p>{ended?'This session has ended. Export your drawing before leaving.':'Anyone with CloudCanvas access and this link can edit or end the session. Export a copy before ending it.'}</p>
 {!ended&&<><input readOnly aria-label="Session link" value={location.href} onFocus={e=>e.target.select()}/>
 <button className="ccPrimary" onClick={()=>run(async()=>{await navigator.clipboard.writeText(location.href);tell('Link copied')})}>Copy link</button>
 <button disabled={busy} onClick={()=>run(async()=>{if(confirm('Delete this shared session for everyone?')){await session.client.end();end(true);notice('Session ended · Export a copy')}})}>End for everyone</button></>}
 <hr/><button onClick={()=>location.replace(location.pathname+'?local='+Date.now())}>Return to local board</button>
 </>:<>
 <p>Start a shared copy of this board. Anyone with CloudCanvas access and the link can edit it. Your local drawing stays separate.</p>
 <p>The encrypted copy stays online until you end the session. Limit of 8 MB after compression.</p>
 <button className="ccPrimary" disabled={busy} onClick={()=>run(start)}>Start live session</button>
 </>}
 {message&&<p role="status">{message}</p>}
 </dialog></>
}
