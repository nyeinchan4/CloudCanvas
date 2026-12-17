import {BoardAI} from "./BoardAI.jsx"
import {DriveSync} from './DriveSync.jsx'
import {buildBackup} from './backup.js'
import {Collections} from './Collections.jsx'
import {firstCatalog,boardKeys} from './collections.js'
import {Controls,BoardMenu} from './controls.jsx'
import {room} from './live.js'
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
 const [dark,theme]=useState(localStorage.theme==='dark'),[show,toggle]=useState(false)
 const [status,notice]=useState(session?'Live · Synced':failed?'Storage unavailable':'Saved locally')
 const fileMenu=useRef(),api=useRef(),drag=useRef(),stage=useRef(),timer=useRef(),pending=useRef(),revision=useRef(0),stamp=useRef()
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
 function save(elements,state,files){
  if(failed||session)return
  const {scrollX,scrollY,zoom,viewBackgroundColor,gridSize,gridModeEnabled,name}=state
  const signature=JSON.stringify([getSceneVersion(elements),elements.length,scrollX,scrollY,zoom.value,viewBackgroundColor,gridSize,gridModeEnabled,name,pref.current,Object.keys(files)])
  if(stamp.current===signature)return
  stamp.current=signature
  const live=elements.filter(e=>!e.isDeleted)
  const used=Object.fromEntries(live.filter(e=>e.fileId&&files[e.fileId]).map(e=>[e.fileId,files[e.fileId]]))
  pending.current={...pref.current,elements:live,files:used,appState:{scrollX,scrollY,zoom,viewBackgroundColor,gridSize,gridModeEnabled,name}}
  revision.current++;notice('Saving…');clearTimeout(timer.current);timer.current=setTimeout(flush,280)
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
 return <><header className="ccHeader"><a href="./" aria-label="CloudCanvas home" onClick={flush}><img src="cloud.svg" alt=""/><b>CloudCanvas</b></a><strong>Canvas Whiteboard</strong>
 {catalog&&<Collections catalog={catalog} change={async next=>{
  if(!await flush())throw Error('Could not save this board. Export a copy before switching.')
  await change(next)
 }}/>}
 <small role="status">{status}</small>
 <div className="ccGroup" title="Applies to selected objects and new drawings">{['Personal','Professional'].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>style(m,font)}>{m}</button>)}</div>
 {mode==='Professional'&&<select aria-label="Professional font" value={font} onChange={e=>style(mode,e.target.value)}>{Object.keys(presets).map(f=><option key={f}>{f}</option>)}</select>}
 {catalog&&<DriveSync catalog={catalog} change={change} backup={async()=>{
  if(!await flush())throw Error('Could not save the current board. Check available browser storage.')
  return buildBackup(await storage,catalog)
 }}/>}
 {catalog&&<BoardAI board={catalog.folders.flatMap(f=>f.boards).find(b=>b.id===catalog.active)} api={api} flush={flush} closeIcons={()=>toggle(false)} mode={mode} font={font} dark={dark} setStyle={style} pickerData={pickerData} iconLookup={iconLookup}/>}
 <Controls fileMenu={fileMenu} iconLookup={iconLookup} api={api} session={session} flush={flush} notice={notice} closeIcons={()=>toggle(false)}/>
 <button className="ccPrimary" onClick={()=>toggle(!show)} aria-expanded={show}>Cloud icons</button>
 <button title="Switch theme" aria-label="Switch theme" onClick={()=>{localStorage.theme=dark?'light':'dark';document.body.classList.toggle('dark',!dark);theme(!dark)}}>{dark?'☀':'☾'}</button></header>
 <div className="ccStage" ref={stage} onDragOverCapture={e=>{if(drag.current){e.preventDefault();e.stopPropagation()}}} onDropCapture={e=>{if(drag.current){e.preventDefault();e.stopPropagation();insert(drag.current,e);drag.current=null}}}>
 <Excalidraw excalidrawAPI={bind.current} initialData={initial.current} theme={dark?'dark':'light'} onChange={changed.current} onLibraryChange={items=>store('library',items).catch(()=>notice('Library save failed'))} UIOptions={{canvasActions:{toggleTheme:false}}}><BoardMenu fileMenu={fileMenu}/></Excalidraw>
 {show&&<Picker close={()=>toggle(false)} insert={insert} drag={drag}/>}</div></>
}
const root=createRoot(document.getElementById('root'))
const token=location.hash.match(/^#live=(.*)$/)?.[1]
if(token){
 async function join(){
  const client=await room(token),scene=await client.read()
  const created=sessionStorage.getItem('new-room')===token
  sessionStorage.removeItem('new-room')
  root.render(<Board data={{...scene,appState:{scrollToContent:true}}} session={{...scene,client,created}}/>)
 }
 join().catch(e=>root.render(<div style={{margin:'10%'}}><p>Could not join the session. {e.message}</p><a href="whiteboard.html">Open local board</a></div>))
}else store('collections').then(catalog=>readBoard(catalog||firstCatalog())).then(initial=>root.render(<Workspace initial={initial}/>)).catch(()=>root.render(<Board data={{}} failed/>))
