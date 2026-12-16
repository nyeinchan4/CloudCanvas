import React,{useEffect,useState,useRef} from 'react'
import {MainMenu,loadFromBlob,newElementWith,reconcileElements,restoreElements,convertToExcalidrawElements,CaptureUpdateAction} from '@excalidraw/excalidraw'
import {room,secret,fingerprint,snapshot} from './live.js'
import {readPages,toDrawio,convertDiagram} from './interchange.js'

function MenuIcon({path}){
 return <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={path}/></svg>
}
export function BoardMenu({fileMenu}){
 const Items=MainMenu.DefaultItems
 const mod=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl+'
 return <MainMenu>
  <MainMenu.Item icon={<MenuIcon path="M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Z"/>} shortcut={mod+'O'} onSelect={()=>fileMenu.current('open')}>Open</MainMenu.Item>
  <Items.SaveToActiveFile/>
  <Items.Export/>
  <MainMenu.Item icon={<MenuIcon path="M12 15V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/>} shortcut={mod+'Shift+E'} onSelect={()=>fileMenu.current('export')}>Export…</MainMenu.Item>
  <Items.SearchMenu/><Items.Help/><Items.ClearCanvas/>
  <MainMenu.Separator/>
  <MainMenu.Group title="Excalidraw links"><Items.Socials/></MainMenu.Group>
  <MainMenu.Separator/><Items.ChangeCanvasBackground/>
 </MainMenu>
}

export function Controls({fileMenu,iconLookup,api,session,flush,notice,closeIcons}){
 const [panel,open]=useState(session?.created?'live':''),[message,tell]=useState(''),[pages,setPages]=useState([]),[busy,wait]=useState(false)
 const input=useRef(),[append,setAppend]=useState(false)
 React.useImperativeHandle(fileMenu,()=>show)
 useEffect(()=>{
  function shortcut(e){
   if(!(e.metaKey||e.ctrlKey)||e.altKey||document.querySelector('dialog[open]')||api.current?.getAppState().openDialog)return
   const key=e.key.toLowerCase()
   if((key==='o'&&!e.shiftKey)||(key==='e'&&e.shiftKey)){
    e.preventDefault();e.stopImmediatePropagation()
    api.current?.updateScene({appState:{openMenu:null}})
    show(key==='o'?'open':'export')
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
 function show(which){setAppend(false);tell('');setPages([]);open(which)}
 async function run(fn){
  wait(true);tell('')
  try{await fn()}catch(e){tell(e.message||'Could not complete the operation.')}finally{wait(false)}
 }
 function download(){
  const editor=api.current
  const xml=toDrawio(editor.getSceneElements(),editor.getFiles())
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([xml],{type:'application/xml'}))
  a.download='Canvas-Whiteboard.drawio'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  open('')
 }
 function nativeDialog(name){
  open('')
  api.current.updateScene({appState:{openDialog:{name},openMenu:null}})
 }
 function applyFile(added,files,keep=false,state={}){
  const editor=api.current,current=editor.getSceneElementsIncludingDeleted()
  const ids=new Set(added.map(e=>e.id))
  const previous=keep?current:current.filter(e=>!ids.has(e.id)).map(e=>e.isDeleted?e:newElementWith(e,{isDeleted:true}))
  if(files.length)editor.addFiles(files)
  editor.setActiveTool({type:'selection'})
  editor.updateScene({elements:[...previous,...added],appState:{...state,selectedElementIds:{},selectedGroupIds:{},fileHandle:null,openMenu:null},captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  if(added.length)editor.scrollToContent(added,{fitToContent:true,maxZoom:1})
 }
 async function load(file){
  setPages([])
  if(/\.(drawio|xml)$/i.test(file.name)){
   const list=await readPages(file,await iconLookup().catch(()=>null))
   if(list.length===1)await add(list[0])
   else setPages(list)
   return
  }
  const editor=api.current
  const scene=await loadFromBlob(file,editor.getAppState(),editor.getSceneElementsIncludingDeleted())
  const {viewBackgroundColor,gridSize,gridModeEnabled}=scene.appState
  applyFile(scene.elements.filter(e=>!e.isDeleted),Object.values(scene.files||{}),false,{viewBackgroundColor,gridSize,gridModeEnabled})
  open('')
 }
 async function add(page){
  const {parts,files,simplified}=await page.load()
  const editor=api.current,current=editor.getSceneElementsIncludingDeleted()
  const live=current.filter(e=>!e.isDeleted)
  const dx=append&&live.length?Math.max(...live.map(e=>e.x+e.width))+80-Math.min(...parts.map(e=>e.x)):0
  const added=convertDiagram(parts,convertToExcalidrawElements,dx)
  applyFile(added,files,append)
  if(simplified){setPages([]);tell('Imported with '+simplified+' unsupported shapes shown as basic objects.')}
  else open('')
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
 return <>
 <button className="ccOutline" onClick={()=>show('live')}>{session&&!ended?'● ':''}Share</button>
 <dialog ref={dialog} className="ccDialog" aria-labelledby="ccDialogTitle" onClose={()=>open('')} onCancel={e=>{if(busy)e.preventDefault()}} onKeyDown={e=>e.stopPropagation()}>
 <div className="ccRow"><b id="ccDialogTitle">{panel==='open'?'Load from file':panel==='export'?'Export':'Share'}</b><button disabled={busy} aria-label="Close" onClick={()=>open('')}>✕</button></div>
 {panel==='open'?<>
 <p>Open an Excalidraw file, a PNG or SVG with embedded scene data, or a draw.io diagram (.drawio or .xml).</p>
 <div className="ccWarning">Loading a file replaces {session?'the shared drawing for everyone':'your current drawing'}. Save a copy first if you want to keep it.</div>
 <label className="ccAppend"><input type="checkbox" disabled={busy} checked={append} onChange={e=>setAppend(e.target.checked)}/> Add draw.io pages beside my drawing instead</label>
 <input ref={input} type="file" hidden accept=".drawio,.xml,.excalidraw,.json,.png,.svg" onChange={e=>{
  const file=e.target.files[0];e.target.value=''
  if(file)run(()=>load(file))
 }}/>
 <button className="ccPrimary" disabled={busy} onClick={()=>input.current.click()}>{busy?'Loading…':'Load from file'}</button>
 {pages.length>0&&<><p>Choose a page</p><div className="ccPages">{pages.map((p,i)=><button key={i} disabled={busy} onClick={()=>run(()=>add(p))}>{p.name}</button>)}</div></>}
 <hr/><button disabled={busy} onClick={()=>nativeDialog('jsonExport')}>Save to disk</button>
 <button disabled={busy} onClick={()=>show('export')}>Export…</button>
 </>:panel==='export'?<>
 <p>Choose a format for your drawing.</p>
 <div className="ccFormats">
 <button onClick={()=>nativeDialog('imageExport')}><MenuIcon path="M3 3h18v18H3ZM3 17l5-5 4 4 4-6 5 6M8 7v1"/><span>Image<small>PNG or SVG</small></span></button>
 <button onClick={()=>run(download)}><MenuIcon path="M8 2h8v6H8ZM2 16h8v6H2Zm12 0h8v6h-8ZM12 8v4m-6 4v-4h12v4"/><span>draw.io<small>Editable .drawio file</small></span></button>
 </div>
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
