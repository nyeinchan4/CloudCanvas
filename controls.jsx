import React,{useEffect,useState,useRef} from 'react'
import {MainMenu,loadFromBlob,newElementWith,reconcileElements,restoreElements,serializeAsJSON,CaptureUpdateAction} from '@excalidraw/excalidraw'
import {room,createRoomCredentials,saveOwnerSecret,formatExpiry,fingerprint,snapshot} from './live.js'
import {readPages,diagramBounds,extractDrawioXml} from './interchange.js'

const TTL_OPTIONS=[
 {label:'24 hours',seconds:86400},
 {label:'7 days',seconds:604800},
 {label:'30 days',seconds:2592000},
 {label:'Never expires',seconds:0}
]
const CURSOR_PALETTE=[
 {background:'#ff8100',stroke:'#c95000'},
 {background:'#2b8a3e',stroke:'#1b6e2d'},
 {background:'#1971c2',stroke:'#115494'},
 {background:'#9c36b5',stroke:'#722287'},
 {background:'#e03131',stroke:'#a61e1e'},
 {background:'#0b7285',stroke:'#084f5c'}
]
const peerColor=id=>{
 let n=0
 for(let i=0;i<id.length;i++)n=(n*31+id.charCodeAt(i))>>>0
 return CURSOR_PALETTE[n%CURSOR_PALETTE.length]
}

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

export function Controls({fileMenu,iconLookup,api,session,flush,notice,closeIcons,boardName,onPlaceDiagrams,onAutoPlaceDiagrams,liveHooks,onLiveState,displayName='',onDisplayNameChange,onDisplayNameBlur}){
 const [panel,open]=useState(session?.created?'live':''),[message,tell]=useState(''),[entries,setEntries]=useState([]),[busy,wait]=useState(false),[xmlInput,setXmlInput]=useState('')
 const [ttl,setTtl]=useState(86400),[peers,setPeers]=useState(1),[expiresAt,setExpiresAt]=useState(session?.expiresAt||session?.client?.expiresAt||null)
 const input=useRef(),exportRef=useRef(),nameRef=useRef(displayName)
 nameRef.current=displayName
 const isViewOnly=session?.role==='view'
 const canEnd=Boolean(session&&(session.client.isOwner||!session.client.editToken?.includes('.')))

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
   if((key==='o'&&!e.shiftKey&&!isViewOnly)||(key==='s'&&!e.shiftKey)||(key==='e'&&e.shiftKey)){
    e.preventDefault();e.stopImmediatePropagation()
    api.current?.updateScene({appState:{openMenu:null}})
    if(key==='o')show('open')
    else exportRef.current()
   }
  }
  window.addEventListener('keydown',shortcut,true)
  return()=>window.removeEventListener('keydown',shortcut,true)
 },[isViewOnly])
 const [ended,end]=useState(false),dialog=useRef()
 useEffect(()=>{onLiveState?.({peers,ended})},[peers,ended])
 useEffect(()=>{
  if(panel){dialog.current.showModal();closeIcons()}
  else dialog.current.close()
 },[panel])
 useEffect(()=>{
  if(!session||ended)return
  let tag=session.version,known=fingerprint(session.elements),stop=false,saveTimer=null,pollTimer=null,writing=false,dirty=false,lastPointer=0
  const sentVersions=new Map((session.elements||[]).map(e=>[e.id,e.version+':'+e.versionNonce]))
  const collaborators=new Map()
  const roleLabel=isViewOnly?'View-only':'Live'
  const updateStatus=count=>notice(roleLabel+' · '+(count>1?count+' online':'Synced'))

  function syncCollaborators(){
   const editor=api.current
   if(editor)editor.updateScene({collaborators:new Map(collaborators),captureUpdate:CaptureUpdateAction.NEVER})
  }
  function applyRemote(remoteElements,remoteFiles){
   const editor=api.current
   if(!editor)return
   if(remoteFiles){
    const existingFiles=editor.getFiles()
    const fresh=Object.values(remoteFiles).filter(f=>f&&!existingFiles[f.id])
    if(fresh.length)editor.addFiles(fresh)
   }
   const remote=restoreElements(remoteElements,null)
   const merged=reconcileElements(editor.getSceneElementsIncludingDeleted(),remote,editor.getAppState())
   for(const e of merged)sentVersions.set(e.id,e.version+':'+e.versionNonce)
   known=fingerprint(merged)
   editor.updateScene({elements:merged,captureUpdate:CaptureUpdateAction.NEVER})
  }
  async function pullFull(){
   if(stop)return
   try{
    const incoming=await session.client.read(tag)
    if(stop||!incoming)return
    if(incoming.expiresAt)setExpiresAt(incoming.expiresAt)
    applyRemote(incoming.elements,incoming.files)
    tag=incoming.version
   }catch(e){
    if(e.message.includes('ended')){end(true);notice('Session ended · Export a copy');return}
    notice('Offline · Retrying…')
   }
  }
  async function flushCheckpoint(){
   if(stop||isViewOnly||writing)return
   const editor=api.current
   if(!editor||editor.getAppState().isLoading)return
   const elements=editor.getSceneElementsIncludingDeleted()
   const sig=fingerprint(elements)
   if(sig===known){dirty=false;return}
   writing=true;dirty=false
   try{
    const next=await session.client.write(snapshot(elements,editor.getFiles()),tag)
    if(stop)return
    if(next){
     tag=next;known=sig
     if(session.client.expiresAt)setExpiresAt(session.client.expiresAt)
    }else{
     await pullFull()
     if(!stop){
      const latest=editor.getSceneElementsIncludingDeleted()
      const retry=await session.client.write(snapshot(latest,editor.getFiles()),tag)
      if(retry){tag=retry;known=fingerprint(latest)}
     }
    }
   }catch(e){
    if(e.message.includes('ended')){end(true);notice('Session ended · Export a copy');return}
    notice(e.message.includes('8 MB')?'Too large · Export a copy':e.message.includes('Rate limit')?e.message:'Offline · Retrying…')
   }finally{
    writing=false
    if(dirty&&!stop){clearTimeout(saveTimer);saveTimer=setTimeout(flushCheckpoint,650)}
   }
  }

  let onlineCount=1
  const ws=session.client.connect({
   onStatus(state){
    if(stop)return
    if(state==='connected'){
     clearInterval(pollTimer);pollTimer=null
     pullFull()
     updateStatus(onlineCount)
    }else{
     notice('Reconnecting…')
     if(!pollTimer)pollTimer=setInterval(()=>pullFull(),4000)
    }
   },
   onWelcome(msg){
    if(stop)return
    onlineCount=msg.peers||1
    setPeers(onlineCount)
    if(msg.expiresAt)setExpiresAt(msg.expiresAt)
    updateStatus(onlineCount)
   },
   onPresence(count){
    if(stop)return
    onlineCount=count||1
    setPeers(onlineCount)
    updateStatus(onlineCount)
   },
   onLeave(peerId,count){
    if(stop)return
    onlineCount=Math.max(1,count||1)
    setPeers(onlineCount)
    if(collaborators.delete(peerId))syncCollaborators()
    updateStatus(onlineCount)
   },
   onEnded(){
    if(stop)return
    collaborators.clear();syncCollaborators()
    end(true);notice('Session ended · Export a copy')
   },
   onSync(version){
    if(stop||!version||version===tag)return
    pullFull()
   },
   onCursor(peerId,payload){
    if(stop||!payload?.pointer)return
    collaborators.set(peerId,{
     pointer:payload.pointer,
     button:payload.button||'up',
     username:payload.username||'Guest',
     color:peerColor(peerId),
     selectedElementIds:payload.selectedElementIds||{}
    })
    syncCollaborators()
   },
   onScene(_peerId,payload){
    if(stop||!payload?.elements?.length)return
    applyRemote(payload.elements,payload.files)
   }
  })

  if(liveHooks){
   liveHooks.current={
    onChange(elements,files){
     if(stop||isViewOnly)return
     const changed=[]
     const attachedFiles={}
     for(const e of elements){
      const stamp=e.version+':'+e.versionNonce
      if(sentVersions.get(e.id)!==stamp){
       sentVersions.set(e.id,stamp)
       changed.push(e)
       if(!e.isDeleted&&e.fileId&&files[e.fileId])attachedFiles[e.fileId]=files[e.fileId]
      }
     }
     if(!changed.length)return
     ws.sendScene({elements:changed,files:attachedFiles},tag)
     dirty=true
     clearTimeout(saveTimer)
     saveTimer=setTimeout(flushCheckpoint,650)
    },
    onPointer(payload){
     if(stop||!ws.connected)return
     const now=Date.now()
     if(now-lastPointer<55)return
     lastPointer=now
     const editor=api.current
     ws.sendCursor({
      pointer:payload.pointer,
      button:payload.button,
      username:nameRef.current.trim()||(session.client.isOwner?'Host':isViewOnly?'Viewer':'Editor'),
      selectedElementIds:editor?.getAppState().selectedElementIds||{}
     })
    }
   }
  }

  const guard=e=>{
   if(!ended&&!isViewOnly&&api.current&&fingerprint(api.current.getSceneElementsIncludingDeleted())!==known){
    e.preventDefault();e.returnValue=true
   }
  }
  window.addEventListener('beforeunload',guard)
  return()=>{
   stop=true
   if(liveHooks)liveHooks.current=null
   clearTimeout(saveTimer);clearInterval(pollTimer)
   ws.close()
   window.removeEventListener('beforeunload',guard)
  }
 },[ended,session,isViewOnly])

 function show(which){tell('');setEntries([]);setXmlInput('');open(which)}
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
 async function loadDrawioFiles(drawioFiles){
  const lookup=await iconLookup().catch(()=>null)
  const {entries:found,multiPage}=await readDrawioQueue(drawioFiles,lookup)
  if(multiPage){
   setEntries(found)
   return
  }
  const items=await materializeEntries(found)
  open('')
  onPlaceDiagrams(items)
 }
 async function loadPastedXml(){
  setEntries([])
  const xml=extractDrawioXml(xmlInput)
  if(!xml)throw Error('Paste valid draw.io XML (<mxfile> or <mxGraphModel>).')
  await loadDrawioFiles([new File([xml],'Pasted diagram.drawio',{type:'application/xml'})])
 }
 async function loadFiles(fileList){
  setEntries([])
  const list=Array.from(fileList||[])
  if(!list.length)return
  const drawioFiles=list.filter(f=>/\.(drawio|xml)$/i.test(f.name))
  const otherFiles=list.filter(f=>!/\.(drawio|xml)$/i.test(f.name))
  if(drawioFiles.length&&otherFiles.length)throw Error('Select either draw.io/XML files or an Excalidraw file.')
  if(drawioFiles.length){
   await loadDrawioFiles(drawioFiles)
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
  const editor=api.current,creds=createRoomCredentials()
  const client=await room(creds.editToken,{ownerSecret:creds.ownerSecret})
  await flush()
  const version=await client.write(snapshot(editor.getSceneElements(),editor.getFiles()),'new',{ttl})
  if(!version)throw Error('Please retry creating the room')
  saveOwnerSecret(client.id,creds.ownerSecret)
  sessionStorage.setItem('new-room',creds.editToken)
  history.replaceState(null,'',location.pathname+'#live='+creds.editToken)
  location.reload()
 }
 const selectedCount=entries.filter(e=>e.selected).length
 const baseUrl=typeof location!=='undefined'?location.origin+location.pathname:''
 const editLink=session?.client.editToken?baseUrl+'#live='+session.client.editToken:''
 const viewLink=session?.client.viewToken?baseUrl+'#view='+session.client.viewToken:''
 const roleBadge=session?(session.client.isOwner?'Host':isViewOnly?'View-only':'Editor'):''
 const expiryText=formatExpiry(expiresAt)

 return <dialog ref={dialog} className="ccDialog" aria-labelledby="ccDialogTitle" onClose={()=>open('')} onCancel={e=>{if(busy)e.preventDefault()}} onKeyDown={e=>e.stopPropagation()}>
 <div className="ccRow"><b id="ccDialogTitle">{panel==='open'?'Import diagrams':'Share'}</b><button disabled={busy} aria-label="Close" onClick={()=>open('')}>✕</button></div>
 {panel==='open'?<>
 <p>Select one or multiple <strong>.drawio</strong> / <strong>.xml</strong> files to place onto this board, or open an <strong>.excalidraw</strong> file.</p>
 <p className="ccHint">Tip: You can also drag and drop .drawio / .xml files or press Ctrl+V directly onto the whiteboard to paste draw.io XML.</p>
 <input ref={input} type="file" multiple hidden accept=".drawio,.xml,.excalidraw,.json" onChange={e=>{
  const files=e.target.files
  if(files?.length)run(()=>loadFiles(files)).finally(()=>{e.target.value=''})
  else e.target.value=''
 }}/>
 <button className="ccPrimary" disabled={busy} onClick={()=>input.current.click()}>{busy?'Loading…':'Choose files'}</button>
 <hr/>
 <label className="ccField">Or paste draw.io XML (e.g. copied from AI)
  <textarea rows={4} placeholder="<mxfile>...</mxfile> or <mxGraphModel>...</mxGraphModel>" value={xmlInput} onChange={e=>setXmlInput(e.target.value)}/>
 </label>
 <button className="ccPrimary" disabled={busy||!xmlInput.trim()} onClick={()=>run(loadPastedXml)}>{busy?'Loading…':'Import XML'}</button>
 {entries.length>0&&<div className="ccPagePicker">
  <div className="ccRow ccPageHeader"><span>Select pages ({selectedCount}/{entries.length})</span><button type="button" disabled={busy} onClick={()=>setEntries(list=>list.map(item=>({...item,selected:selectedCount<list.length})))}>{selectedCount<entries.length?'Select all':'Clear all'}</button></div>
  <div className="ccPages">{entries.map(item=><label key={item.key} className="ccPageOption"><input type="checkbox" disabled={busy} checked={item.selected} onChange={e=>setEntries(list=>list.map(x=>x.key===item.key?{...x,selected:e.target.checked}:x))}/><span>{item.label}</span></label>)}</div>
  <div className="ccPageActions">
   <button className="ccPrimary" disabled={busy||!selectedCount} onClick={()=>run(()=>launchSelected(false))}>Place on whiteboard</button>
   <button disabled={busy||!selectedCount} onClick={()=>run(()=>launchSelected(true))}>Auto-place all</button>
  </div>
 </div>}
 </>:session?<>
 <div className="ccShareMeta">
  <span className="ccBadge">{roleBadge}</span>
  {!ended&&<span className="ccBadge">{peers} online</span>}
  {!ended&&<span className="ccBadge">{expiryText?'Expires in '+expiryText:'Never expires'}</span>}
 </div>
 <p>{ended?'This session has ended. Export your drawing before leaving.':isViewOnly?'You have view-only access to this live session.':'End-to-end encrypted live session. Share the view-only link for read-only review or the edit link for collaboration.'}</p>
 {!ended&&<>
 <label className="ccField">Display name
  <input type="text" maxLength={32} placeholder={session.client.isOwner?'Host':isViewOnly?'Viewer':'Editor'} value={displayName} onChange={e=>onDisplayNameChange?.(e.target.value)} onBlur={()=>onDisplayNameBlur?.()}/>
 </label>
 {!isViewOnly&&editLink&&<div className="ccLinkRow">
  <label className="ccField">Edit link (can view &amp; edit, cannot end session)
   <input readOnly aria-label="Edit link" value={editLink} onFocus={e=>e.target.select()}/>
  </label>
  <button className="ccPrimary" onClick={()=>run(async()=>{await navigator.clipboard.writeText(editLink);tell('Edit link copied')})}>Copy edit link</button>
 </div>}
 {viewLink&&<div className="ccLinkRow">
  <label className="ccField">View-only link (read-only)
   <input readOnly aria-label="View-only link" value={viewLink} onFocus={e=>e.target.select()}/>
  </label>
  <button onClick={()=>run(async()=>{await navigator.clipboard.writeText(viewLink);tell('View-only link copied')})}>Copy view link</button>
 </div>}
 {canEnd&&<button className="ccDangerBtn" disabled={busy} onClick={()=>run(async()=>{if(confirm('End this shared session for everyone?')){await session.client.end();end(true);notice('Session ended · Export a copy')}})}>End for everyone</button>}
 </>}
 <hr/><button onClick={()=>location.replace(location.pathname+'?local='+Date.now())}>Return to local board</button>
 </>:<>
 <p>Start an end-to-end encrypted live session. You get separate <strong>Edit</strong> and <strong>View-only</strong> links, and only you (the host) can end the session.</p>
 <label className="ccField">Session expires after
  <select value={ttl} onChange={e=>setTtl(Number(e.target.value))}>
   {TTL_OPTIONS.map(o=><option key={o.seconds} value={o.seconds}>{o.label}</option>)}
  </select>
 </label>
 <p className="ccHint">{ttl===0?'Session stays active until you end it. Limit of 8 MB compressed.':'Encrypted data is automatically deleted when the session expires. Limit of 8 MB compressed.'}</p>
 <button className="ccPrimary" disabled={busy} onClick={()=>run(start)}>Start live session</button>
 </>}
 {message&&<p role="status">{message}</p>}
 </dialog>
}
