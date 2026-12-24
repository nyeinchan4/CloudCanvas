import {BoardAI} from "./BoardAI.jsx"
import {DriveSync} from './DriveSync.jsx'
import {buildBackup} from './backup.js'
import {Collections} from './Collections.jsx'
import {firstCatalog,boardKeys} from './collections.js'
import {Controls,BoardMenu,readDrawioQueue,materializeEntries} from './controls.jsx'
import {convertDiagram,extractDrawioXml} from './interchange.js'
import {room,parseShareHash,generateUsername} from './live.js'
import {awsGroups,groupParts} from './awsGroups.js'
import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Excalidraw,getSceneVersion,convertToExcalidrawElements,viewportCoordsToSceneCoords,newElementWith,restoreElements,CaptureUpdateAction} from '@excalidraw/excalidraw'

const presets={Inter:21,Roboto:22,'Open Sans':23}
function defaults(mode,font){
 const pro=mode==='Professional'
 return {currentItemRoughness:pro?0:1,currentItemRoundness:pro?'sharp':'round',currentItemArrowType:pro?'sharp':'round',currentItemFillStyle:pro?'solid':'hachure',currentItemFontFamily:pro?presets[font]:5}
}
const storage=new Promise((resolve,reject)=>{
 const req=indexedDB.open('cloudcanvas-whiteboard',1)
 req.onupgradeneeded=()=>req.result.createObjectStore('scenes')
 req.onsuccess=()=>resolve(req.result)
 req.onerror=()=>reject(req.error)
})
async function store(key,value){
 const db=await storage
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('scenes',value===undefined?'readonly':'readwrite')
  const table=tx.objectStore('scenes')
  const req=value===undefined?table.get(key):table.put(value,key)
  tx.oncomplete=()=>resolve(req.result)
  tx.onabort=()=>reject(tx.error)
 })
}
const libraries={}
const favorites=['EC2','Lambda','S3','RDS','VPC','ECS','EKS','DynamoDB','Cloudfront','Route 53','API Gateway','Elastic Load Balancing','Virtual Machines','Virtual Machine','Virtual Networks','Kubernetes Services','Storage Accounts','SQL Database','App Services','Application Gateways','Azure Firewall','Key Vaults','Load Balancers','Functions']
const rank=n=>favorites.findIndex(s=>s.toLowerCase()===n.toLowerCase())+1||999
const src=svg=>'data:image/svg+xml;base64,'+btoa(Array.from(new TextEncoder().encode(svg),c=>String.fromCharCode(c)).join(''))
function pickerData(provider){
 return libraries[provider]??=fetch(provider+'.json').then(r=>r.json()).then(list=>list.map(([name,group,svg],i)=>({id:'cc-'+provider+'-'+i,name,group,svg,terms:(name+' '+group).toLowerCase()})).sort((a,b)=>rank(a.name)-rank(b.name)||a.name.localeCompare(b.name)))
}
const normalized=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
async function iconLookup(){
 const maps=await Promise.all(['aws','azure'].map(async p=>new Map((await pickerData(p)).map(i=>[normalized(i.name),i]))))
 maps[0].set('efs',maps[0].get('elasticfilesystem'))
 const lookup=value=>{
  if(!value||!/(aws|azure)/i.test(value)||value.startsWith('data:'))return
  const name=value.replace(/\.svg$/i,'').split(/[./]/).pop()
  const icon=maps[/azure/i.test(value)?1:0].get(normalized(name))
  if(icon)return src(icon.svg).replace(';base64,',',')
 }
 lookup.groups=awsGroups(await pickerData("aws"))
 return lookup
}
function Picker({close,insert,drag}){
 const [provider,set]=useState('aws'),[icons,load]=useState(null),[query,search]=useState(''),[limit,more]=useState(60)
 useEffect(()=>{let active=true;load(null);pickerData(provider).then(v=>active&&load(v)).catch(()=>{delete libraries[provider];if(active)load([])});return()=>{active=false}},[provider])
 const aliases={aks:'kubernetes services',vm:'virtual machine',vnet:'virtual network',alb:'load balanc',nlb:'load balanc',elb:'load balanc',apim:'api management',acr:'container registr',sqs:'sqs'}
 const term=query.trim().toLowerCase().replace(/^(aws|azure) +/,'')
 const matches=i=>i.terms.includes(term)||Object.hasOwn(aliases,term)&&i.terms.includes(aliases[term])
 const aws=provider==='aws'
 const groups=React.useMemo(()=>aws&&icons?awsGroups(icons):[],[aws,icons]).filter(matches)
 const results=icons?.filter(i=>(!aws||!i.name.startsWith('Group '))&&matches(i))
 const itemButton=i=><button title={i.name} aria-label={i.name} key={i.id} draggable onDragStart={e=>{drag.current=i;e.dataTransfer.setData('text/plain',i.name)}} onDragEnd={()=>drag.current=null} onClick={()=>insert(i)}>
 {i.color?<span className={'awsBoundary'+(i.center?' centered':'')+(i.svg?' badge':'')} style={{background:i.fill,borderColor:i.border,borderStyle:i.dashed?'dashed':'solid',color:i.ink}}>{i.svg&&<img draggable={false} src={src(i.svg)} alt=""/>}</span>:<img draggable={false} src={src(i.svg)} alt=""/>}
 <span>{i.name}</span></button>
 return <aside className="ccPicker" onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')close()}}>
 <div className="ccRow"><b>Cloud icons</b><button onClick={close} aria-label="Close icons">✕</button></div>
 <div className="ccGroup">{['aws','azure'].map(p=><button key={p} aria-pressed={p===provider} onClick={()=>{set(p);more(60);search('')}}>{p==='aws'?'AWS':'Azure'}</button>)}</div>
 <input autoFocus type="search" placeholder={'Search '+(provider==='aws'?'AWS':'Azure')+' icons'} aria-label="Search cloud icons" value={query} onChange={e=>{search(e.target.value);more(60)}}/>
 <small>{icons?icons.length?(results.length+groups.length)+' icons · Click or drag to add':'Could not load icons. Reopen to retry.':'Loading icons…'}</small>
 <div className="ccGrid" key={provider+term}>
 {groups.length>0&&<details className="awsGroups" open><summary>AWS / Groups <small>{groups.length}</small></summary><div>{groups.map(itemButton)}</div></details>}
 {aws&&results?.length>0&&<b className="awsServices">AWS / Services</b>}
 {results?.slice(0,limit).map(itemButton)}
 {results?.length>limit&&<button className="ccMore" onClick={()=>more(limit+90)}>Show more</button>}</div>
 </aside>
}
async function readBoard(catalog){
 const [scene,library]=await Promise.all([store(catalog.active),store('library')])
 return {catalog,data:{...scene,library}}
}
async function saveCatalog(prev,next,copies){
 const db=await storage
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('scenes','readwrite')
  const table=tx.objectStore('scenes')
  const check=table.get('collections')
  let stale=false
  check.onsuccess=()=>{
   if((check.result?.revision??0)!==prev.revision){stale=true;tx.abort();return}
   const keep=new Set(boardKeys(next))
   for(const key of boardKeys(prev))if(!keep.has(key))table.delete(key)
   for(const [key,scene] of copies)table.add(scene,key)
   table.put(next,'collections')
  }
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(Error(stale?'Collections changed in another tab. Reload to see the latest list.':'Could not save collections. Check available browser storage.'))
 })
}
function Workspace({initial}){
 const [workspace,setWorkspace]=useState(initial)
 const {catalog,data}=workspace
 async function change(next,copies=[]){
  const updated=next.active===catalog.active?{catalog:next,data}:await readBoard(next)
  await saveCatalog(catalog,next,copies)
  setWorkspace(updated)
 }
 return <Board key={catalog.active} data={data} catalog={catalog} change={change}/>
}
function Board({data,failed,session,catalog,change}){
 const [mode,setMode]=useState(data.mode||'Personal'),[font,setFont]=useState(data.font||'Inter')
 const [dark,theme]=useState(localStorage.theme==='dark'),[show,toggle]=useState(false),[menuOpen,setMenuOpen]=useState(false),[hideHeader,setHideHeader]=useState(false),[liveState,setLiveState]=useState({peers:1,ended:false}),[aiActive,setAiActive]=useState(false)
 const [displayName,setDisplayName]=useState(()=>{
  if(!session)return ''
  try{
   const saved=(localStorage.getItem('cc-collab-name')||'').trim()
   if(saved)return saved
   const generated=generateUsername()
   localStorage.setItem('cc-collab-name',generated)
   return generated
  }catch{return generateUsername()}
 })
 function updateDisplayName(next){
  setDisplayName(next)
  try{localStorage.setItem('cc-collab-name',next)}catch{}
 }
 function commitDisplayName(){
  if(!displayName.trim())updateDisplayName(generateUsername())
 }
 const [status,notice]=useState(session?(session.role==='view'?'View-only · Live':'Live · Synced'):failed?'Storage unavailable':'Saved locally')
 const [placement,setPlacement]=useState(null),[cursor,setCursor]=useState(null)
 const fileMenu=useRef(),driveMenu=useRef(),aiMenu=useRef(),api=useRef(),drag=useRef(),stage=useRef(),timer=useRef(),pending=useRef(),revision=useRef(0),stamp=useRef(),spaceHeld=useRef(false),liveHooks=useRef(null),menuWrap=useRef()
 const pref=useRef({mode,font})
 const bind=useRef(editor=>api.current=editor),changed=useRef((...args)=>save(...args))
 const initial=useRef({elements:data.elements||[],files:data.files||{},libraryItems:data.library||[],appState:{...data.appState,...defaults(mode,font)}})
 const writing=useRef(Promise.resolve(true))
 function flush(){
  clearTimeout(timer.current)
  if(!pending.current||failed)return writing.current
  const version=revision.current
  const snapshot=pending.current
  pending.current=null
  writing.current=store(catalog.active,snapshot).then(()=>{
   if(revision.current===version)notice('Saved locally')
   return true
  }).catch(()=>{
   if(revision.current===version){pending.current=snapshot;notice('Save failed · Export a copy')}
   return false
  })
  return writing.current
 }
 useEffect(()=>{
  const hide=()=>{if(document.hidden)flush()}
  window.addEventListener('pagehide',flush);document.addEventListener('visibilitychange',hide)
  return()=>{window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',hide)}
 },[])
 function toggleFullscreen(){
  setMenuOpen(false)
  if(document.fullscreenElement){
   document.exitFullscreen?.().catch(()=>{})
   setHideHeader(false)
  }else if(document.documentElement.requestFullscreen){
   document.documentElement.requestFullscreen().then(()=>setHideHeader(true)).catch(()=>setHideHeader(v=>!v))
  }else{
   setHideHeader(v=>!v)
  }
 }
 useEffect(()=>{
  function onKey(e){
   if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.key!=='F11')return
   if(document.querySelector('dialog[open]')||api.current?.getAppState().openDialog||api.current?.getAppState().editingTextElement)return
   const active=document.activeElement
   if(active&&(active.matches('input,textarea,select')||active.isContentEditable))return
   e.preventDefault();e.stopImmediatePropagation()
   toggleFullscreen()
  }
  function onFullscreen(){
   if(!document.fullscreenElement)setHideHeader(false)
  }
  window.addEventListener('keydown',onKey,true)
  document.addEventListener('fullscreenchange',onFullscreen)
  return()=>{
   window.removeEventListener('keydown',onKey,true)
   document.removeEventListener('fullscreenchange',onFullscreen)
  }
 },[])
 useEffect(()=>{
  if(!menuOpen)return
  const onDown=e=>{if(!menuWrap.current?.contains(e.target))setMenuOpen(false)}
  const onKey=e=>{if(e.key==='Escape')setMenuOpen(false)}
  window.addEventListener('pointerdown',onDown,true);window.addEventListener('keydown',onKey,true)
  return()=>{window.removeEventListener('pointerdown',onDown,true);window.removeEventListener('keydown',onKey,true)}
 },[menuOpen])
 useEffect(()=>{
  if(!placement)return
  function down(e){
   if(e.key==='Escape'){e.preventDefault();setPlacement(null);setCursor(null);notice('Placement cancelled')}
   if(e.code==='Space')spaceHeld.current=true
  }
  function up(e){if(e.code==='Space')spaceHeld.current=false}
  window.addEventListener('keydown',down,true);window.addEventListener('keyup',up,true)
  return()=>{spaceHeld.current=false;window.removeEventListener('keydown',down,true);window.removeEventListener('keyup',up,true)}
 },[placement])
 function appendDiagramAt(item,sceneX,sceneY,select=true){
  const editor=api.current
  if(!editor)return []
  const existing=editor.getSceneElementsIncludingDeleted()
  const dx=sceneX-(item.bounds.minX+item.bounds.width/2)
  const dy=sceneY-(item.bounds.minY+item.bounds.height/2)
  const added=convertDiagram(item.parts,convertToExcalidrawElements,dx,dy)
  if(item.files?.length){
   const known=editor.getFiles()
   const fresh=item.files.filter(f=>!known[f.id])
   if(fresh.length)editor.addFiles(fresh)
  }
  editor.setActiveTool({type:'selection'})
  editor.updateScene({
   elements:[...existing,...added],
   appState:select?{selectedElementIds:Object.fromEntries(added.map(e=>[e.id,true])),selectedGroupIds:{},openMenu:null}:{openMenu:null},
   captureUpdate:CaptureUpdateAction.IMMEDIATELY
  })
  return added
 }
 function autoPlaceDiagrams(items){
  const editor=api.current
  if(!editor||!items?.length)return
  const existing=editor.getSceneElementsIncludingDeleted()
  const live=existing.filter(e=>!e.isDeleted)
  const state=editor.getAppState()
  const r=stage.current?.getBoundingClientRect()
  const center=r?viewportCoordsToSceneCoords({clientX:r.left+r.width/2,clientY:r.top+r.height/2},state):{x:0,y:0}
  let cursorX=live.length?Math.max(...live.map(e=>e.x+(e.width||0)))+80:center.x-items[0].bounds.width/2
  const baseY=live.length?Math.min(...live.map(e=>e.y)):center.y-items[0].bounds.height/2
  const allAdded=[],fileMap=new Map()
  let simplified=0
  for(const item of items){
   const dx=cursorX-item.bounds.minX
   const dy=baseY-item.bounds.minY
   allAdded.push(...convertDiagram(item.parts,convertToExcalidrawElements,dx,dy))
   for(const f of item.files||[])fileMap.set(f.id,f)
   simplified+=item.simplified||0
   cursorX+=item.bounds.width+80
  }
  const known=editor.getFiles()
  const fresh=[...fileMap.values()].filter(f=>!known[f.id])
  if(fresh.length)editor.addFiles(fresh)
  editor.setActiveTool({type:'selection'})
  editor.updateScene({
   elements:[...existing,...allAdded],
   appState:{selectedElementIds:Object.fromEntries(allAdded.map(e=>[e.id,true])),selectedGroupIds:{},openMenu:null},
   captureUpdate:CaptureUpdateAction.IMMEDIATELY
  })
  if(allAdded.length)editor.scrollToContent(allAdded,{fitToContent:true,maxZoom:1})
  setPlacement(null);setCursor(null)
  notice('Placed '+items.length+(items.length===1?' diagram':' diagrams')+(simplified?' ('+simplified+' simplified)':''))
 }
 function startPlacement(items){
  if(!items?.length)return
  toggle(false)
  setPlacement({items,index:0,placed:0,simplified:0})
  notice('Click on the whiteboard to place '+items[0].label)
 }
 function placeCurrentAt(clientX,clientY){
  const editor=api.current
  if(!editor||!placement)return
  const item=placement.items[placement.index]
  const {x,y}=viewportCoordsToSceneCoords({clientX,clientY},editor.getAppState())
  appendDiagramAt(item,x,y,true)
  const placed=placement.placed+1
  const simplified=placement.simplified+(item.simplified||0)
  const nextIndex=placement.index+1
  if(nextIndex>=placement.items.length){
   setPlacement(null);setCursor(null)
   notice('Placed '+placed+(placed===1?' diagram':' diagrams')+(simplified?' ('+simplified+' simplified)':''))
  }else{
   setPlacement({...placement,index:nextIndex,placed,simplified})
   notice('Click on the whiteboard to place '+placement.items[nextIndex].label)
  }
 }
 function skipCurrent(){
  if(!placement)return
  const nextIndex=placement.index+1
  if(nextIndex>=placement.items.length){
   setPlacement(null);setCursor(null)
   notice(placement.placed?'Placed '+placement.placed+(placement.placed===1?' diagram':' diagrams'):'Placement finished')
  }else{
   setPlacement({...placement,index:nextIndex})
   notice('Click on the whiteboard to place '+placement.items[nextIndex].label)
  }
 }
 async function handlePastedDrawio(files){
  try{
   notice('Loading pasted diagram…')
   const lookup=await iconLookup().catch(()=>null)
   const {entries}=await readDrawioQueue(files,lookup)
   const items=await materializeEntries(entries)
   if(items.length===1&&api.current){
    const editor=api.current
    const hadLive=editor.getSceneElements().some(e=>!e.isDeleted)
    const r=stage.current?.getBoundingClientRect()
    const center=r?viewportCoordsToSceneCoords({clientX:r.left+r.width/2,clientY:r.top+r.height/2},editor.getAppState()):{x:0,y:0}
    const added=appendDiagramAt(items[0],center.x,center.y,true)
    if(!hadLive&&added.length)editor.scrollToContent(added,{fitToContent:true,maxZoom:1})
    notice('Pasted '+items[0].label+(items[0].simplified?' ('+items[0].simplified+' simplified)':''))
   }else{
    startPlacement(items)
   }
  }catch(e){
   notice(e.message||'Could not paste draw.io XML')
  }
 }
 useEffect(()=>{
  if(session?.role==='view')return
  function onPaste(e){
   if(document.querySelector('dialog[open]')||api.current?.getAppState().openDialog||api.current?.getAppState().editingTextElement)return
   const active=document.activeElement
   if(active&&(active.matches('input,textarea,select')||active.isContentEditable))return
   const files=Array.from(e.clipboardData?.files||[]).filter(f=>/\.(drawio|xml)$/i.test(f.name))
   if(files.length){
    e.preventDefault();e.stopImmediatePropagation()
    handlePastedDrawio(files)
    return
   }
   const xml=extractDrawioXml(e.clipboardData?.getData('text/plain'))
   if(!xml)return
   e.preventDefault();e.stopImmediatePropagation()
   handlePastedDrawio([new File([xml],'Pasted diagram.drawio',{type:'application/xml'})])
  }
  window.addEventListener('paste',onPaste,true)
  return()=>window.removeEventListener('paste',onPaste,true)
 },[session?.role])
 async function handleDroppedDrawio(files,clientX,clientY){
  try{
   notice('Loading '+files.length+(files.length===1?' file…':' files…'))
   const lookup=await iconLookup().catch(()=>null)
   const {entries}=await readDrawioQueue(files,lookup)
   const items=await materializeEntries(entries)
   if(items.length===1&&api.current){
    const {x,y}=viewportCoordsToSceneCoords({clientX,clientY},api.current.getAppState())
    appendDiagramAt(items[0],x,y,true)
    notice('Placed '+items[0].label+(items[0].simplified?' ('+items[0].simplified+' simplified)':''))
   }else{
    startPlacement(items)
   }
  }catch(e){
   notice(e.message||'Could not import dropped file')
  }
 }
 function save(elements,state,files){
  if(session){liveHooks.current?.onChange?.(elements,files);return}
  if(failed)return
  const {scrollX,scrollY,zoom,viewBackgroundColor,gridSize,gridModeEnabled,name}=state
  const signature=JSON.stringify([getSceneVersion(elements),elements.length,scrollX,scrollY,zoom.value,viewBackgroundColor,gridSize,gridModeEnabled,name,pref.current,Object.keys(files)])
  if(stamp.current===signature)return
  stamp.current=signature
  const live=elements.filter(e=>!e.isDeleted)
  const used=Object.fromEntries(live.filter(e=>e.fileId&&files[e.fileId]).map(e=>[e.fileId,files[e.fileId]]))
  pending.current={...pref.current,elements:live,files:used,appState:{scrollX,scrollY,zoom,viewBackgroundColor,gridSize,gridModeEnabled,name}}
  revision.current++;notice('Saved locally');clearTimeout(timer.current);timer.current=setTimeout(flush,280)
 }
 function style(next,f,applyToExisting=false){
  const editor=api.current
  if(!editor)return
  setMode(next);setFont(f);pref.current={mode:next,font:f}
  const appState=defaults(next,f),selected=editor.getAppState().selectedElementIds
  const elements=editor.getSceneElementsIncludingDeleted().map(e=>{
   if(!applyToExisting&&!selected[e.id]&&!selected[e.containerId])return e
   if(e.type==='text')return newElementWith(e,{fontFamily:appState.currentItemFontFamily,lineHeight:1.25})
   if(!['rectangle','ellipse','diamond','line','arrow'].includes(e.type))return e
   return newElementWith(e,{roughness:appState.currentItemRoughness,fillStyle:appState.currentItemFillStyle,roundness:next==='Professional'||e.type==='ellipse'?null:{type:e.type==='rectangle'?3:2}})
  })
  editor.updateScene({appState,elements:restoreElements(elements,null,{refreshDimensions:true}),captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  save(editor.getSceneElements(),editor.getAppState(),editor.getFiles())
 }
 function insert(item,event){
  const editor=api.current,r=stage.current.getBoundingClientRect()
  if(!editor)return
  const state=editor.getAppState()
  let {x,y}=viewportCoordsToSceneCoords({clientX:event?.clientX??r.left+(r.width-(r.width>720?315:0))/2,clientY:event?.clientY??r.top+r.height/2},state)
  const existing=editor.getSceneElementsIncludingDeleted()
  if(item.color){
   if(!event)while(existing.some(e=>e.type==='rectangle'&&Math.abs(e.x-x+65)<18&&Math.abs(e.y-y+65)<18)){x+=26;y+=26}
  }else if(!event)while(existing.some(e=>Math.abs(e.x-x+36)<42&&Math.abs(e.y-y+36)<42)){x+=90;if(x*state.zoom.value+state.scrollX*state.zoom.value>r.width-340){x-=270;y+=100}}
  const parts=item.color?groupParts(item,x,y):[{type:'image',fileId:item.id,x:x-36,y:y-36,width:72,height:72,status:'saved',customData:{service:item.name}}]
  const groupId=item.color?crypto.randomUUID():null
  const added=convertToExcalidrawElements(parts).map(e=>groupId?{...e,groupIds:[groupId]}:e)
  if(item.svg)editor.addFiles([{id:item.id,dataURL:src(item.svg),mimeType:'image/svg+xml',created:Date.now()}])
  editor.setActiveTool({type:'selection'})
  editor.updateScene({elements:groupId?[...added,...existing]:[...existing,...added],appState:{selectedElementIds:Object.fromEntries(added.map(e=>[e.id,true])),selectedGroupIds:groupId?{[groupId]:true}:{}},captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  if(r.width<720)toggle(false)
 }
 const activeBoard=catalog?.folders.flatMap(f=>f.boards).find(b=>b.id===catalog.active)
 const activeItem=placement?.items[placement.index]
 const zoom=api.current?.getAppState().zoom?.value||1
 const isViewOnly=session?.role==='view'
 return <><header className={'ccHeader'+(hideHeader?' ccHeaderHidden':'')}><a href="./" aria-label="CloudCanvas home" onClick={flush}><img src="cloud.svg" alt=""/><b>CloudCanvas</b></a><strong>Canvas Whiteboard</strong>
 {catalog&&<Collections catalog={catalog} change={async next=>{
  if(!await flush())throw Error('Could not save this board. Export a copy before switching.')
  await change(next)
 }}/>}
 <small role="status">{status}</small>
 {session&&!liveState.ended&&<label className="ccNameWrap" title="Your display name (click to edit)">
  <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>
  <input className="ccNameInput" type="text" maxLength={32} aria-label="Display name" placeholder="Your name" value={displayName} onChange={e=>updateDisplayName(e.target.value)} onBlur={commitDisplayName} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter')e.currentTarget.blur()}}/>
 </label>}
 {!isViewOnly&&mode==='Professional'&&<select aria-label="Professional font" value={font} onChange={e=>style(mode,e.target.value)}>{Object.keys(presets).map(f=><option key={f}>{f}</option>)}</select>}
 {!isViewOnly&&<div className="ccGroup" title="Applies to selected objects and new drawings">{['Personal','Professional'].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>style(m,font)}>{m}</button>)}</div>}
 <div className="ccTopMenuWrap" ref={menuWrap}>
  <button className="ccOutline ccMenuTrigger" aria-label="Menu" title="Menu" aria-haspopup="menu" aria-expanded={menuOpen} onClick={()=>setMenuOpen(v=>!v)}>
   <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
   {((session&&!liveState.ended)||aiActive)&&<span className="ccLiveDot" aria-hidden="true"/>}
  </button>
  {menuOpen&&<div className="ccTopMenu" role="menu">
   {!isViewOnly&&<button role="menuitem" onClick={()=>{setMenuOpen(false);fileMenu.current('open')}}>
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Z"/></svg>
    <span>Import</span>
   </button>}
   <button role="menuitem" onClick={()=>{setMenuOpen(false);fileMenu.current('export')}}>
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/></svg>
    <span>Export</span>
   </button>
   <button role="menuitem" onClick={()=>{setMenuOpen(false);fileMenu.current('live')}}>
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>
    <span>Share{session&&!liveState.ended?(liveState.peers>1?' · '+liveState.peers+' online':' · Live'):''}</span>
   </button>
   {!isViewOnly&&<button role="menuitem" aria-pressed={show} onClick={()=>{setMenuOpen(false);toggle(!show)}}>
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 19h11a4.5 4.5 0 0 0 .9-8.9A6 6 0 0 0 6.8 8.3 4 4 0 0 0 6.5 19Z"/></svg>
    <span>Cloud icons</span>
   </button>}
   {catalog&&<button role="menuitem" onClick={()=>{setMenuOpen(false);driveMenu.current?.()}}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path fill="#249b60" d="M8 2h8L6 20H2l-2-4z"/><path fill="#ffb51a" d="M8 2h8l8 14h-8z"/><path fill="#4285f4" d="M8 13h14l2 3-3 5H4z"/></svg>
    <span>Sync Drive</span>
   </button>}
   {catalog&&<button role="menuitem" onClick={()=>{setMenuOpen(false);aiMenu.current?.()}}>
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/></svg>
    <span>AI{aiActive?' · Connected':''}</span>
   </button>}
   <hr/>
   <button role="menuitem" onClick={toggleFullscreen}>
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
    <span>Fullscreen</span>
    <kbd className="ccKbd">F11</kbd>
   </button>
   <button role="menuitem" onClick={()=>{setMenuOpen(false);localStorage.theme=dark?'light':'dark';document.body.classList.toggle('dark',!dark);theme(!dark)}}>
    <span className="ccThemeIcon" aria-hidden="true">{dark?'☀':'☾'}</span>
    <span>{dark?'Day mode':'Night mode'}</span>
   </button>
  </div>}
 </div></header>
 {catalog&&<DriveSync catalog={catalog} driveMenu={driveMenu} change={change} backup={async()=>{
  if(!await flush())throw Error('Could not save the current board. Check available browser storage.')
  return buildBackup(await storage,catalog)
 }}/>}
 {catalog&&<BoardAI board={activeBoard} api={api} flush={flush} closeIcons={()=>toggle(false)} mode={mode} font={font} dark={dark} setStyle={style} pickerData={pickerData} iconLookup={iconLookup} aiMenu={aiMenu} onActiveChange={setAiActive}/>}
 <Controls fileMenu={fileMenu} iconLookup={iconLookup} api={api} session={session} flush={flush} notice={notice} closeIcons={()=>toggle(false)} boardName={activeBoard?.name} onPlaceDiagrams={startPlacement} onAutoPlaceDiagrams={autoPlaceDiagrams} liveHooks={liveHooks} onLiveState={setLiveState} displayName={displayName} onDisplayNameChange={updateDisplayName} onDisplayNameBlur={commitDisplayName}/>
 <div className={'ccStage'+(placement?' placing':'')} ref={stage}
  onPointerMoveCapture={e=>{
   if(!placement||!stage.current)return
   const r=stage.current.getBoundingClientRect()
   setCursor({x:e.clientX-r.left,y:e.clientY-r.top})
  }}
  onPointerLeave={()=>{if(placement)setCursor(null)}}
  onPointerDownCapture={e=>{
   if(!placement)return
   if(e.target.closest('.ccPlaceBar'))return
   if(e.button!==0||spaceHeld.current)return
   e.preventDefault();e.stopPropagation()
   placeCurrentAt(e.clientX,e.clientY)
  }}
  onDragOverCapture={e=>{
   if(isViewOnly)return
   if(drag.current||e.dataTransfer?.types?.includes('Files')){e.preventDefault();if(drag.current)e.stopPropagation()}
  }}
  onDropCapture={e=>{
   if(isViewOnly)return
   if(drag.current){e.preventDefault();e.stopPropagation();insert(drag.current,e);drag.current=null;return}
   const dropped=Array.from(e.dataTransfer?.files||[]).filter(f=>/\.(drawio|xml)$/i.test(f.name))
   if(dropped.length){e.preventDefault();e.stopPropagation();handleDroppedDrawio(dropped,e.clientX,e.clientY)}
  }}>
 <Excalidraw excalidrawAPI={bind.current} initialData={initial.current} theme={dark?'dark':'light'} isCollaborating={Boolean(session)} viewModeEnabled={isViewOnly} onPointerUpdate={payload=>liveHooks.current?.onPointer?.(payload)} onChange={changed.current} onLibraryChange={items=>store('library',items).catch(()=>notice('Library save failed'))} UIOptions={{canvasActions:{toggleTheme:false,export:false,saveToActiveFile:false,saveAsImage:false,loadScene:false}}}><BoardMenu/></Excalidraw>
 {activeItem&&<div className="ccPlaceBar" role="status">
  <span>Placing {placement.index+1}/{placement.items.length}: <b>{activeItem.label}</b> — Click on the board</span>
  <button type="button" className="ccPrimary" onClick={()=>autoPlaceDiagrams(placement.items.slice(placement.index))}>{placement.items.length-placement.index>1?'Auto-place remaining':'Auto-place'}</button>
  {placement.items.length-placement.index>1&&<button type="button" onClick={skipCurrent}>Skip</button>}
  <button type="button" onClick={()=>{setPlacement(null);setCursor(null);notice('Placement cancelled')}}>Cancel</button>
 </div>}
 {activeItem&&cursor&&<div className="ccPlaceGhost" style={{left:cursor.x,top:cursor.y,width:Math.max(48,activeItem.bounds.width*zoom),height:Math.max(32,activeItem.bounds.height*zoom)}}>
  <span>{activeItem.label} · {Math.round(activeItem.bounds.width)}×{Math.round(activeItem.bounds.height)}</span>
 </div>}
 {show&&<Picker close={()=>toggle(false)} insert={insert} drag={drag}/>}</div></>
}
const root=createRoot(document.getElementById('root'))
const shared=parseShareHash(location.hash)
if(shared){
 async function join(){
  const client=await room(shared.token,{mode:shared.mode}),scene=await client.read()
  const created=sessionStorage.getItem('new-room')===shared.token
  sessionStorage.removeItem('new-room')
  root.render(<Board data={{...scene,appState:{scrollToContent:true}}} session={{...scene,client,created,role:shared.mode}}/>)
 }
 join().catch(e=>root.render(<div style={{margin:'10%'}}><p>Could not join the session. {e.message}</p><a href="whiteboard.html">Open local board</a></div>))
}else store('collections').then(catalog=>readBoard(catalog||firstCatalog())).then(initial=>root.render(<Workspace initial={initial}/>)).catch(()=>root.render(<Board data={{}} failed/>))
