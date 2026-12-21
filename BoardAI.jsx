import React,{useEffect,useRef,useState} from 'react'
import {convertToExcalidrawElements,CaptureUpdateAction,newElementWith,restoreElements,exportToBlob,exportToSvg,getSceneVersion} from '@excalidraw/excalidraw'
import {awsGroups,groupParts} from './awsGroups.js'
import {readPages,toDrawio,convertDiagram} from './interchange.js'

const svgDataUrl=svg=>'data:image/svg+xml;base64,'+btoa(Array.from(new TextEncoder().encode(svg),c=>String.fromCharCode(c)).join(''))
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')
const arrowhead=v=>!v||v==='none'?null:v

function trimEdgePoint(point,next,target){
 if(!target)return point
 const dx=next[0]-point[0],dy=next[1]-point[1]
 const factor=Math.max(Math.abs(dx)/((target.width||72)/2+6),Math.abs(dy)/((target.height||72)/2+6))
 if(factor>1)return [point[0]+dx/factor,point[1]+dy/factor]
 return point
}

function serializeBoardState(editor,{mode,font,dark,appliedSeq}){
 const a=editor.getAppState()
 const live=editor.getSceneElements().filter(e=>!e.isDeleted)
 const boundText=new Map()
 const iconLabel=new Map()
 const awsFrameGroups=new Map()
 for(const e of live){
  if(e.type==='text'&&e.containerId)boundText.set(e.containerId,e.text)
  if(e.type==='text'&&e.customData?.iconLabelFor)iconLabel.set(e.customData.iconLabelFor,e.text)
  if(e.customData?.awsFrame&&e.groupIds?.length){
   const gid=e.groupIds[0]
   if(!awsFrameGroups.has(gid))awsFrameGroups.set(gid,[])
   awsFrameGroups.get(gid).push(e)
  }
 }
 const awsFrameSkip=new Set()
 const awsFrameLabel=new Map()
 for(const members of awsFrameGroups.values()){
  const rect=members.find(e=>e.type==='rectangle')
  const txt=members.find(e=>e.type==='text')
  if(rect){
   if(txt)awsFrameLabel.set(rect.id,txt.text)
   for(const m of members)if(m.id!==rect.id)awsFrameSkip.add(m.id)
  }
 }
 const elements=[]
 for(const e of live){
  if(e.type==='text'&&(e.containerId||e.customData?.iconLabelFor))continue
  if(awsFrameSkip.has(e.id))continue
  const isGroup=Boolean(e.customData?.awsFrame&&e.type==='rectangle')
  const item={
   id:e.id,
   type:isGroup?'group':e.type,
   x:Math.round(e.x),
   y:Math.round(e.y),
   width:Math.round(e.width||0),
   height:Math.round(e.height||0)
  }
  const text=isGroup?awsFrameLabel.get(e.id):(e.type==='text'?e.text:(boundText.get(e.id)||iconLabel.get(e.id)))
  if(text)item.text=text
  if(e.strokeColor&&e.strokeColor!=='transparent')item.stroke=e.strokeColor
  if(e.backgroundColor&&e.backgroundColor!=='transparent')item.fill=e.backgroundColor
  if(e.strokeStyle&&e.strokeStyle!=='solid')item.strokeStyle=e.strokeStyle
  if(e.groupIds?.length)item.groupIds=e.groupIds
  if(e.customData?.service)item.service=e.customData.service
  if(e.customData?.provider)item.provider=e.customData.provider
  if(e.customData?.groupPreset)item.preset=e.customData.groupPreset
  if(e.type==='arrow'||e.type==='line'){
   if(e.points?.length){
    const last=e.points.at(-1)
    item.endX=Math.round(e.x+last[0])
    item.endY=Math.round(e.y+last[1])
   }
   if(e.startBinding?.elementId)item.startId=e.startBinding.elementId
   if(e.endBinding?.elementId)item.endId=e.endBinding.elementId
  }
  elements.push(item)
 }
 return {
  mode,
  font,
  dark,
  appliedSeq,
  viewportCenter:{
   x:Math.round(a.width/2/a.zoom.value-a.scrollX),
   y:Math.round(a.height/2/a.zoom.value-a.scrollY)
  },
  elements
 }
}

function appendLegacy(editor,session,batch){
 const a=editor.getAppState()
 const existing=editor.getSceneElementsIncludingDeleted()
 const marker=session.id+'/'+batch.seq
 if(existing.some(e=>e.customData?.aiBatch===marker))return
 const parts=batch.elements.map(e=>{
  const base={type:e.type,x:e.x+session.x,y:e.y+session.y,strokeColor:e.stroke||'#4263eb',roughness:a.currentItemRoughness}
  const label={text:e.text,fontSize:18,fontFamily:a.currentItemFontFamily,strokeColor:e.stroke||'#4263eb'}
  if(e.type==='text')return {...base,...label}
  if(e.text)base.label=label
  if(e.type==='arrow'||e.type==='line')return {...base,points:[[0,0],[e.endX-e.x,e.endY-e.y]]}
  return {...base,width:e.width||180,height:e.height||90,backgroundColor:e.fill||'transparent',fillStyle:'solid'}
 })
 const added=convertToExcalidrawElements(parts).map(e=>({...e,customData:{aiBatch:marker}}))
 editor.updateScene({elements:[...existing,...added],captureUpdate:CaptureUpdateAction.IMMEDIATELY})
}

async function applyAddElements(editor,session,op,pickerData){
 const a=editor.getAppState()
 const existing=editor.getSceneElementsIncludingDeleted()
 const marker=session.id+'/'+op.seq
 if(existing.some(e=>e.customData?.aiBatch===marker))return
 const ox=op.coordinateMode==='relative'?session.x:0
 const oy=op.coordinateMode==='relative'?session.y:0
 const needAws=op.elements.some(e=>(e.type==='icon'&&e.provider==='aws')||e.type==='group')
 const needAzure=op.elements.some(e=>e.type==='icon'&&e.provider==='azure')
 const [awsList,azureList]=await Promise.all([
  needAws?pickerData('aws'):Promise.resolve([]),
  needAzure?pickerData('azure'):Promise.resolve([])
 ])
 const awsMap=new Map(awsList.map(i=>[norm(i.name),i]))
 const azureMap=new Map(azureList.map(i=>[norm(i.name),i]))
 const groupList=needAws?awsGroups(awsList):[]
 const groupMap=new Map(groupList.map(g=>[norm(g.name),g]))
 const newFiles=[]
 const addedFileIds=new Set(Object.keys(editor.getFiles()))
 function ensureFile(id,svg){
  if(!svg||addedFileIds.has(id))return
  addedFileIds.add(id)
  newFiles.push({id,dataURL:svgDataUrl(svg),mimeType:'image/svg+xml',created:Date.now()})
 }

 const boxMap=new Map()
 for(const e of existing){
  if(!e.isDeleted)boxMap.set(e.id,{x:e.x,y:e.y,width:e.width||72,height:e.height||72})
 }
 // Pre-register geometry for non-connector items in this batch so connectors can bind to them.
 for(const e of op.elements){
  if(e.type==='arrow'||e.type==='line')continue
  const w=e.width||(e.type==='icon'?72:e.type==='group'?320:180)
  const h=e.height||(e.type==='icon'?72:e.type==='group'?220:90)
  boxMap.set(e.id,{x:e.x+ox,y:e.y+oy,width:w,height:h})
 }

 const bgParts=[],fgParts=[]
 for(const e of op.elements){
  const x=e.x+ox,y=e.y+oy
  const groupIds=e.groupIds||[]
  if(e.type==='group'){
   const preset=groupMap.get(norm(e.preset))
   const w=e.width||320,h=e.height||220
   if(preset){
    const frameGid=crypto.randomUUID()
    const pieces=groupParts(preset,x+w/2,y+h/2,a.currentItemFontFamily,w,h,e.text??preset.label)
    ensureFile(preset.id,preset.svg)
    pieces.forEach((piece,i)=>{
     bgParts.push({
      ...piece,
      id:i===0?e.id:crypto.randomUUID(),
      groupIds:[frameGid,...groupIds],
      customData:{...piece.customData,groupPreset:preset.name,aiGroupRoot:e.id,aiBatch:marker}
     })
    })
   }else{
    bgParts.push({
     id:e.id,type:'rectangle',x,y,width:w,height:h,
     strokeColor:e.stroke||'#5A6C86',backgroundColor:e.fill||'transparent',
     fillStyle:'solid',strokeStyle:e.strokeStyle||'dashed',strokeWidth:e.strokeWidth||1,
     roughness:a.currentItemRoughness,groupIds,
     ...(e.text?{label:{text:e.text,fontSize:e.fontSize||14,fontFamily:a.currentItemFontFamily,strokeColor:e.stroke||'#5A6C86',verticalAlign:'top'}}:{}),
     customData:{aiBatch:marker}
    })
   }
   continue
  }
  if(e.type==='icon'){
   const map=e.provider==='azure'?azureMap:awsMap
   const iconObj=map.get(norm(e.icon))
   const w=e.width||72,h=e.height||72
   if(iconObj){
    ensureFile(iconObj.id,iconObj.svg)
    fgParts.push({
     id:e.id,type:'image',fileId:iconObj.id,x,y,width:w,height:h,status:'saved',
     opacity:e.opacity??100,groupIds,
     customData:{service:iconObj.name,provider:e.provider,aiBatch:marker}
    })
    if(e.text){
     fgParts.push({
      id:crypto.randomUUID(),type:'text',text:e.text,
      x:x+w/2,y:y+h+6,textAlign:'center',
      fontSize:e.fontSize||14,fontFamily:a.currentItemFontFamily,
      strokeColor:e.stroke||'#202938',roughness:a.currentItemRoughness,groupIds,
      customData:{iconLabelFor:e.id,aiBatch:marker}
     })
    }
   }else{
    fgParts.push({
     id:e.id,type:'rectangle',x,y,width:w,height:h,
     strokeColor:e.stroke||'#4263eb',backgroundColor:e.fill||'transparent',
     fillStyle:'solid',roughness:a.currentItemRoughness,groupIds,
     label:{text:e.text||e.icon,fontSize:e.fontSize||14,fontFamily:a.currentItemFontFamily,strokeColor:e.stroke||'#202938'},
     customData:{service:e.icon,provider:e.provider,aiBatch:marker}
    })
   }
   continue
  }
  if(e.type==='arrow'||e.type==='line'){
   const startBox=e.startId?boxMap.get(e.startId):null
   const endBox=e.endId?boxMap.get(e.endId):null
   let startPt=[x,y]
   let endPt=e.endX!=null&&e.endY!=null?[e.endX+ox,e.endY+oy]:endBox?[endBox.x+endBox.width/2,endBox.y+endBox.height/2]:[x+120,y]
   if(startBox&&e.startId&&(e.endX==null||e.endY==null)){
    startPt=[startBox.x+startBox.width/2,startBox.y+startBox.height/2]
   }
   let pts
   if(Array.isArray(e.points)){
    pts=e.points
   }else{
    const sPt=startBox&&e.startId?trimEdgePoint(startPt,endPt,startBox):startPt
    const ePt=endBox&&e.endId?trimEdgePoint(endPt,startPt,endBox):endPt
    startPt=sPt
    pts=[[0,0],[ePt[0]-sPt[0],ePt[1]-sPt[1]]]
   }
   fgParts.push({
    id:e.id,type:e.type,x:startPt[0],y:startPt[1],points:pts,
    strokeColor:e.stroke||'#27364b',strokeStyle:e.strokeStyle||'solid',
    strokeWidth:e.strokeWidth||2,opacity:e.opacity??100,
    roughness:a.currentItemRoughness,
    roundness:a.currentItemArrowType==='sharp'?null:{type:2},
    startArrowhead:e.startArrowhead?arrowhead(e.startArrowhead):null,
    endArrowhead:e.endArrowhead!==undefined?arrowhead(e.endArrowhead):(e.type==='arrow'?'arrow':null),
    ...(e.startId?{start:{id:e.startId}}:{}),
    ...(e.endId?{end:{id:e.endId}}:{}),
    ...(e.text?{label:{text:e.text,fontSize:e.fontSize||14,fontFamily:a.currentItemFontFamily,strokeColor:e.stroke||'#27364b'}}:{}),
    groupIds,
    customData:{aiBatch:marker}
   })
   continue
  }
  const base={
   id:e.id,type:e.type,x,y,
   strokeColor:e.stroke||'#27364b',
   strokeStyle:e.strokeStyle||'solid',
   strokeWidth:e.strokeWidth||2,
   opacity:e.opacity??100,
   roughness:a.currentItemRoughness,
   roundness:a.currentItemRoundness==='sharp'||e.type==='ellipse'?null:{type:e.type==='rectangle'?3:2},
   groupIds,
   customData:{aiBatch:marker}
  }
  if(e.type==='text'){
   fgParts.push({...base,text:e.text,fontSize:e.fontSize||18,fontFamily:a.currentItemFontFamily,textAlign:e.textAlign||'left'})
  }else{
   const label=e.text?{text:e.text,fontSize:e.fontSize||16,fontFamily:a.currentItemFontFamily,strokeColor:e.stroke||'#202938'}:undefined
   fgParts.push({...base,width:e.width||180,height:e.height||90,backgroundColor:e.fill||'transparent',fillStyle:a.currentItemFillStyle||'solid',...(label?{label}:{})})
  }
 }

 if(newFiles.length)editor.addFiles(newFiles)
 const bgAdded=bgParts.length?convertToExcalidrawElements(bgParts,{regenerateIds:false}):[]
 const fgAdded=fgParts.length?convertDiagram(fgParts,convertToExcalidrawElements,0):[]

 // Also bind connectors whose startId/endId pointed to existing or background elements.
 const allMerged=[...bgAdded,...existing,...fgAdded]
 const byId=new Map(allMerged.map(el=>[el.id,el]))
 const updatedSet=new Set()
 for(const p of fgParts){
  if(p.type!=='arrow'&&p.type!=='line')continue
  const conn=byId.get(p.id)
  if(!conn)continue
  for(const [side,ref] of [['start',p.start],['end',p.end]]){
   if(!ref?.id)continue
   const target=byId.get(ref.id)
   if(!target||target.isDeleted||target.containerId)continue
   if(!conn[side+'Binding']){
    const nextConn=newElementWith(conn,{[side+'Binding']:{elementId:target.id,focus:0,gap:5}})
    byId.set(conn.id,nextConn)
    updatedSet.add(conn.id)
   }
   const refs=target.boundElements||[]
   if(!refs.some(r=>r.id===conn.id)){
    const nextTarget=newElementWith(target,{boundElements:[...refs,{type:conn.type,id:conn.id}]})
    byId.set(target.id,nextTarget)
    updatedSet.add(target.id)
   }
  }
 }
 const finalElements=updatedSet.size?allMerged.map(el=>byId.get(el.id)||el):allMerged
 editor.updateScene({elements:finalElements,captureUpdate:CaptureUpdateAction.IMMEDIATELY})
 if(op.scrollToContent&&(bgAdded.length||fgAdded.length)){
  editor.scrollToContent([...bgAdded,...fgAdded],{fitToContent:true,maxZoom:1})
 }
}

function applyUpdateElements(editor,op){
 const existing=editor.getSceneElementsIncludingDeleted()
 const patchById=new Map(op.updates.map(u=>[u.id,u]))
 const labelUpdates=new Map()
 const awsGroupMoves=new Map()
 const iconMoves=new Map()
 const byId=new Map(existing.map(e=>[e.id,e]))

 for(const [id,u] of patchById){
  const el=byId.get(id)
  if(!el||el.isDeleted)continue
  if(u.text!==undefined&&el.type!=='text')labelUpdates.set(id,u.text)
  if(el.customData?.awsFrame&&el.groupIds?.length){
   const dx=(u.x??el.x)-el.x,dy=(u.y??el.y)-el.y
   awsGroupMoves.set(el.groupIds[0],{dx,dy,text:u.text,x:u.x??el.x,y:u.y??el.y,width:u.width??el.width})
  }
  if(el.type==='image'){
   const dx=(u.x??el.x)-el.x,dy=(u.y??el.y)-el.y
   if(dx||dy||u.text!==undefined)iconMoves.set(id,{dx,dy,text:u.text})
  }
 }

 const next=existing.map(el=>{
  if(el.isDeleted)return el
  if(el.type==='text'&&el.containerId&&labelUpdates.has(el.containerId)){
   const text=labelUpdates.get(el.containerId)
   return newElementWith(el,{text,originalText:text})
  }
  if(el.type==='text'&&el.customData?.iconLabelFor&&iconMoves.has(el.customData.iconLabelFor)){
   const m=iconMoves.get(el.customData.iconLabelFor)
   const patch={}
   if(m.dx)patch.x=el.x+m.dx
   if(m.dy)patch.y=el.y+m.dy
   if(m.text!==undefined){patch.text=m.text;patch.originalText=m.text}
   return Object.keys(patch).length?newElementWith(el,patch):el
  }
  if(!patchById.has(el.id)&&el.customData?.awsFrame&&el.groupIds?.length&&awsGroupMoves.has(el.groupIds[0])){
   const m=awsGroupMoves.get(el.groupIds[0])
   const patch={}
   if(m.dx)patch.x=el.x+m.dx
   if(m.dy)patch.y=el.y+m.dy
   if(el.type==='text'&&m.text!==undefined){patch.text=m.text;patch.originalText=m.text}
   return Object.keys(patch).length?newElementWith(el,patch):el
  }
  const u=patchById.get(el.id)
  if(!u)return el
  const patch={}
  if(u.x!==undefined)patch.x=u.x
  if(u.y!==undefined)patch.y=u.y
  if(u.width!==undefined)patch.width=u.width
  if(u.height!==undefined)patch.height=u.height
  if(u.stroke!==undefined)patch.strokeColor=u.stroke
  if(u.fill!==undefined)patch.backgroundColor=u.fill
  if(u.strokeStyle!==undefined)patch.strokeStyle=u.strokeStyle
  if(u.strokeWidth!==undefined)patch.strokeWidth=u.strokeWidth
  if(u.opacity!==undefined)patch.opacity=u.opacity
  if(u.groupIds!==undefined)patch.groupIds=u.groupIds
  if(el.type==='text'){
   if(u.text!==undefined){patch.text=u.text;patch.originalText=u.text}
   if(u.fontSize!==undefined)patch.fontSize=u.fontSize
   if(u.textAlign!==undefined)patch.textAlign=u.textAlign
  }
  if(el.type==='arrow'||el.type==='line'){
   const baseX=u.x??el.x,baseY=u.y??el.y
   if(Array.isArray(u.points))patch.points=u.points
   else if(u.endX!==undefined||u.endY!==undefined){
    const last=el.points?.at(-1)||[100,0]
    const ex=u.endX??(el.x+last[0]),ey=u.endY??(el.y+last[1])
    patch.points=[[0,0],[ex-baseX,ey-baseY]]
   }
   if(u.startArrowhead!==undefined)patch.startArrowhead=arrowhead(u.startArrowhead)
   if(u.endArrowhead!==undefined)patch.endArrowhead=arrowhead(u.endArrowhead)
   if(u.startId!==undefined)patch.startBinding=u.startId?{elementId:u.startId,focus:0,gap:5}:null
   if(u.endId!==undefined)patch.endBinding=u.endId?{elementId:u.endId,focus:0,gap:5}:null
  }
  return Object.keys(patch).length?newElementWith(el,patch):el
 })
 editor.updateScene({elements:restoreElements(next,null,{refreshDimensions:true}),captureUpdate:CaptureUpdateAction.IMMEDIATELY})
}

function applyDeleteElements(editor,op){
 const existing=editor.getSceneElementsIncludingDeleted()
 const targets=new Set(op.ids)
 const awsGroupsToRemove=new Set()
 for(const e of existing){
  if(targets.has(e.id)&&e.customData?.awsFrame&&e.groupIds?.length){
   awsGroupsToRemove.add(e.groupIds[0])
  }
 }
 for(const e of existing){
  if(e.containerId&&targets.has(e.containerId))targets.add(e.id)
  if(e.customData?.iconLabelFor&&targets.has(e.customData.iconLabelFor))targets.add(e.id)
  if(e.customData?.awsFrame&&e.groupIds?.length&&awsGroupsToRemove.has(e.groupIds[0]))targets.add(e.id)
 }
 const next=existing.map(e=>{
  if(targets.has(e.id))return e.isDeleted?e:newElementWith(e,{isDeleted:true})
  if(e.boundElements?.some(b=>targets.has(b.id))){
   return newElementWith(e,{boundElements:e.boundElements.filter(b=>!targets.has(b.id))})
  }
  return e
 })
 editor.updateScene({elements:next,captureUpdate:CaptureUpdateAction.IMMEDIATELY})
}

async function applyGroupElements(editor,session,op,pickerData){
 const existing=editor.getSceneElementsIncludingDeleted()
 const targetIds=new Set(op.elementIds)
 // Include bound text & icon labels of targeted elements
 for(const e of existing){
  if(e.isDeleted)continue
  if((e.containerId&&targetIds.has(e.containerId))||(e.customData?.iconLabelFor&&targetIds.has(e.customData.iconLabelFor))){
   targetIds.add(e.id)
  }
 }
 if(op.action==='ungroup'){
  const next=existing.map(e=>{
   if(!targetIds.has(e.id)||e.isDeleted||!e.groupIds?.length)return e
   const filtered=op.groupId?e.groupIds.filter(g=>g!==op.groupId):[]
   return newElementWith(e,{groupIds:filtered})
  })
  editor.updateScene({elements:next,captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  return
 }

 const members=existing.filter(e=>!e.isDeleted&&targetIds.has(e.id))
 if(!members.length)return
 const next=existing.map(e=>{
  if(!targetIds.has(e.id)||e.isDeleted)return e
  if(e.groupIds?.includes(op.groupId))return e
  return newElementWith(e,{groupIds:[...(e.groupIds||[]),op.groupId]})
 })
 let containerAdded=[]
 if(op.preset){
  const awsList=await pickerData('aws')
  const presetItem=awsGroups(awsList).find(g=>norm(g.name)===norm(op.preset))
  if(presetItem){
   const pad=op.padding||40
   const minX=Math.min(...members.map(e=>e.x))-pad
   const minY=Math.min(...members.map(e=>e.y))-pad-24
   const maxX=Math.max(...members.map(e=>e.x+(e.width||72)))+pad
   const maxY=Math.max(...members.map(e=>e.y+(e.height||72)))+pad
   const w=Math.max(130,maxX-minX),h=Math.max(130,maxY-minY)
   const a=editor.getAppState()
   const frameGid=crypto.randomUUID()
   const pieces=groupParts(presetItem,minX+w/2,minY+h/2,a.currentItemFontFamily,w,h,op.label||presetItem.label)
   if(presetItem.svg&&!editor.getFiles()[presetItem.id]){
    editor.addFiles([{id:presetItem.id,dataURL:svgDataUrl(presetItem.svg),mimeType:'image/svg+xml',created:Date.now()}])
   }
   const marker=session.id+'/'+op.seq
   const parts=pieces.map((piece,i)=>({
    ...piece,
    id:i===0?(op.containerId||crypto.randomUUID()):crypto.randomUUID(),
    groupIds:[frameGid,op.groupId],
    customData:{...piece.customData,groupPreset:presetItem.name,aiGroupRoot:op.containerId,aiBatch:marker}
   }))
   containerAdded=convertToExcalidrawElements(parts,{regenerateIds:false})
  }
 }
 editor.updateScene({elements:[...containerAdded,...next],captureUpdate:CaptureUpdateAction.IMMEDIATELY})
}

async function applyImportDrawio(editor,op,iconLookup){
 const lookup=await iconLookup().catch(()=>null)
 const pages=await readPages(new Blob([op.xml],{type:'application/xml'}),lookup)
 const page=pages[Math.min(op.pageIndex||0,pages.length-1)]
 const {parts,files}=await page.load()
 const current=editor.getSceneElementsIncludingDeleted()
 const live=current.filter(e=>!e.isDeleted)
 const dx=op.append&&live.length?Math.max(...live.map(e=>e.x+(e.width||0)))+80-Math.min(...parts.map(e=>e.x)):0
 const added=convertDiagram(parts,convertToExcalidrawElements,dx)
 const ids=new Set(added.map(e=>e.id))
 const previous=op.append?current:current.filter(e=>!ids.has(e.id)).map(e=>e.isDeleted?e:newElementWith(e,{isDeleted:true}))
 if(files.length)editor.addFiles(files)
 editor.updateScene({elements:[...previous,...added],captureUpdate:CaptureUpdateAction.IMMEDIATELY})
 if(added.length)editor.scrollToContent(added,{fitToContent:true,maxZoom:1})
}

function blobToBase64(blob){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(String(reader.result).split(',')[1]||'')
  reader.onerror=()=>reject(reader.error)
  reader.readAsDataURL(blob)
 })
}

async function renderPreview(editor,params,mode){
 const elements=editor.getSceneElements().filter(e=>!e.isDeleted)
 if(!elements.length)throw Error('Board is empty; nothing to preview.')
 const files=editor.getFiles()
 const appState={
  ...editor.getAppState(),
  exportBackground:true,
  exportWithDarkMode:Boolean(params.darkMode),
  viewBackgroundColor:params.darkMode?'#121212':(editor.getAppState().viewBackgroundColor||'#ffffff')
 }
 const exportPadding=params.padding??20
 if(params.format==='svg'){
  const svg=await exportToSvg({elements,appState,files,exportPadding})
  return {svg:svg.outerHTML,elementCount:elements.length,mode}
 }
 const maxWidth=params.maxWidth||1200
 const blob=await exportToBlob({
  elements,appState,files,exportPadding,
  mimeType:'image/png',
  getDimensions:(w,h)=>{
   if(w<=maxWidth)return {width:Math.round(w),height:Math.round(h),scale:1}
   const scale=maxWidth/w
   return {width:Math.round(maxWidth),height:Math.round(h*scale),scale}
  }
 })
 const bmp=await createImageBitmap(blob)
 const width=bmp.width,height=bmp.height
 bmp.close()
 const base64=await blobToBase64(blob)
 return {base64,width,height,elementCount:elements.length,mode}
}

export function BoardAI({board,api,closeIcons,flush,mode,font,dark,setStyle,pickerData,iconLookup,aiMenu,onActiveChange}){
 const key='cc-mcp:'+board.id
 const dialog=useRef()
 const [session,set]=useState(()=>JSON.parse(localStorage.getItem(key)||'null'))
 const [busy,wait]=useState(false),[message,say]=useState(''),[status,report]=useState('')
 const prefRef=useRef({mode,font,dark})
 prefRef.current={mode,font,dark}
 const syncedSig=useRef('')
 const handledReqs=useRef(new Set())

 React.useImperativeHandle(aiMenu,()=>()=>{closeIcons();say('');dialog.current.showModal()})
 useEffect(()=>{onActiveChange?.(Boolean(session))},[session])

 function save(next){
  if(next)localStorage.setItem(key,JSON.stringify(next))
  else localStorage.removeItem(key)
  set(next)
 }
 const endpoint='/api/ai/'+session?.id
 const headers={Authorization:'Bearer '+session?.owner}

 async function pushBoardState(activeSession,appliedSeq,force=false){
  const editor=api.current
  if(!editor||!activeSession)return
  const els=editor.getSceneElements()
  const {mode:m,font:f,dark:d}=prefRef.current
  const sig=JSON.stringify([getSceneVersion(els),els.length,m,f,d,appliedSeq])
  if(!force&&syncedSig.current===sig)return
  const payload=serializeBoardState(editor,{mode:m,font:f,dark:d,appliedSeq})
  const r=await fetch('/api/ai/'+activeSession.id,{
   method:'PUT',
   headers:{Authorization:'Bearer '+activeSession.owner,'Content-Type':'application/json'},
   body:JSON.stringify(payload)
  })
  if(r.ok)syncedSig.current=sig
 }

 async function handleRpc(activeSession,req){
  if(handledReqs.current.has(req.reqId))return
  handledReqs.current.add(req.reqId)
  const editor=api.current
  let body
  try{
   if(!editor)throw Error('Whiteboard editor not ready.')
   if(req.type==='export_drawio'){
    const xml=toDrawio(editor.getSceneElements(),editor.getFiles())
    body={reqId:req.reqId,ok:true,data:{xml}}
   }else if(req.type==='get_board_preview'){
    const data=await renderPreview(editor,req.params||{},prefRef.current.mode)
    body={reqId:req.reqId,ok:true,data}
   }else{
    throw Error('Unsupported request type: '+req.type)
   }
  }catch(e){
   body={reqId:req.reqId,ok:false,error:e.message||'Request failed'}
  }
  await fetch('/api/ai/'+activeSession.id+'/response',{
   method:'POST',
   headers:{Authorization:'Bearer '+activeSession.owner,'Content-Type':'application/json'},
   body:JSON.stringify(body)
  }).catch(()=>{})
 }

 useEffect(()=>{
  function sync(e){if(e.key===key)set(JSON.parse(e.newValue))}
  window.addEventListener('storage',sync)
  return ()=>window.removeEventListener('storage',sync)
 },[key])

 useEffect(()=>{
  if(!session)return
  let stop=false,timer
  async function receive(){
   try{
    if(Date.now()>=session.expires){save(null);say('Connection expired.');return}
    await pushBoardState(session,session.after)
    if(stop)return
    const r=await fetch(endpoint+'?after='+session.after+'&v=2',{headers})
    if(stop)return
    if(r.status===410){save(null);say('Connection ended.');return}
    if(!r.ok)throw Error()
    const payload=await r.json()
    if(stop)return
    report('')
    const batches=Array.isArray(payload)?payload:(payload.ops||[])
    const requests=Array.isArray(payload)?[]:(payload.requests||[])
    let nextAfter=session.after
    if(batches.length&&api.current){
     for(const batch of batches){
      const opType=batch.op||'draw_diagram'
      if(opType==='draw_diagram')appendLegacy(api.current,session,batch)
      else if(opType==='add_elements')await applyAddElements(api.current,session,batch,pickerData)
      else if(opType==='update_elements')applyUpdateElements(api.current,batch)
      else if(opType==='delete_elements')applyDeleteElements(api.current,batch)
      else if(opType==='group_elements')await applyGroupElements(api.current,session,batch,pickerData)
      else if(opType==='set_board_mode'){
       prefRef.current={...prefRef.current,mode:batch.mode,font:batch.font}
       setStyle(batch.mode,batch.font,batch.applyToExisting)
      }
      else if(opType==='import_drawio')await applyImportDrawio(api.current,batch,iconLookup)
      nextAfter=batch.seq
     }
     await new Promise(resolve=>requestAnimationFrame(resolve))
     await pushBoardState(session,nextAfter,true)
     if(!stop&&await flush()&&!stop){
      save({...session,after:nextAfter})
      for(const req of requests)if(!stop)await handleRpc(session,req)
      return
     }
    }
    for(const req of requests)if(!stop)await handleRpc(session,req)
   }catch{if(!stop)report('Unable to sync. Retrying…')}
   if(!stop)timer=setTimeout(receive,document.hidden?4000:1500)
  }
  receive()
  return ()=>{stop=true;clearTimeout(timer)}
 },[session])

 async function run(fn){
  wait(true);say('')
  try{await fn()}catch{say('Action failed. Check browser permissions or your connection.')}
  finally{wait(false)}
 }
 async function start(){
  const a=api.current.getAppState()
  const r=await fetch('/api/ai',{method:'POST'})
  if(!r.ok)throw Error()
  const created={...await r.json(),after:0,x:a.width/2/a.zoom.value-a.scrollX,y:a.height/2/a.zoom.value-a.scrollY}
  syncedSig.current=''
  await pushBoardState(created,0,true).catch(()=>{})
  save(created)
 }
 async function revoke(){
  const r=await fetch(endpoint,{headers,method:'DELETE'})
  if(!r.ok&&r.status!==410)throw Error()
  save(null);say('Access revoked.')
 }
 function copy(value){
  return ()=>run(async()=>{await navigator.clipboard.writeText(value);say('Copied.')})
 }
 const url=location.origin+'/mcp/'+session?.id
 const config={mcpServers:{cloudcanvas:{type:'http',url,headers:{Authorization:'Bearer '+session?.token}}}}
 return <dialog ref={dialog} className="ccDialog" aria-label="AI connection" onKeyDown={e=>e.stopPropagation()}>
  <div className="ccRow"><b>AI connection</b><button aria-label="Close AI" onClick={()=>dialog.current.close()}>✕</button></div>
  <p style={{overflowWrap:'anywhere'}}>{board.name} · Streamable HTTP MCP</p>
  {session?<>
   <p>Expires {new Date(session.expires).toLocaleString()} · {session.after} operations applied</p>
   <input readOnly aria-label="MCP URL" value={url} onFocus={e=>e.target.select()}/>
   <button disabled={busy} onClick={copy(url)}>Copy URL</button>
   <button disabled={busy} onClick={copy(session.token)}>Copy token</button>
   <p>Use the token as a Bearer credential. The configuration includes it. Keep both private.</p>
   <button disabled={busy} className="ccPrimary" onClick={copy(JSON.stringify(config,null,2))}>Copy MCP config</button>
   <button disabled={busy} onClick={()=>run(revoke)}>Revoke</button>
   <p role="status">{status}</p>
  </>:<>
   <p>Allow an MCP client to read and edit this board for 24 hours: search AWS &amp; Azure icons, switch Personal/Professional mode, add/update/delete/group elements, import/export draw.io XML, and preview the rendered canvas.</p>
   <p>Anyone with the token can inspect and edit this board while connected. Keep this board open in one tab for live previews and exports. Revoke at any time to end access.</p>
   <button className="ccPrimary" disabled={busy} onClick={()=>run(start)}>Connect for 24 hours</button>
  </>}
  <div role="status">{message}</div>
 </dialog>
}
