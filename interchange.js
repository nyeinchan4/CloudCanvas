import {groupParts,matchGroup,styles} from './awsGroups.js'
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll('\n','&#10;')
const font={21:'Inter',22:'Roboto',23:'Open Sans',5:'Excalifont'}
const color=c=>c==='transparent'?'none':c
export function toDrawio(elements,files){
 const active=elements.filter(e=>!e.isDeleted)
 const native=new Map(),aliases=new Map(),members=new Map()
 for(const e of active){
  const gid=e.groupIds?.[0]
  if(!gid||!e.customData?.awsFrame)continue
  if(!members.has(gid))members.set(gid,[])
  members.get(gid).push(e)
 }
 for(const subset of members.values()){
  const rect=subset.find(e=>e.type==='rectangle'),text=subset.find(e=>e.type==='text')
  const item=styles.find(i=>i.id===rect?.customData.awsFrame)
  if(!item||subset.length!==(item.key?3:2)||!text||rect.angle||rect.roundness)continue
  if(rect.strokeColor!==item.border||rect.backgroundColor!==item.fill||text.strokeColor!==item.ink)continue
  native.set(rect.id,{style:item.style,label:text.text===text.customData.text?text.customData.label:text.text})
  for(const e of subset)if(e!==rect)aliases.set(e.id,rect.id)
 }
 const list=active.filter(e=>!aliases.has(e.id))
 const ids=new Map(list.map((e,i)=>[e.id,'v'+i]))
 for(const [id,rect] of aliases)ids.set(id,ids.get(rect))
 const labels=new Map(list.filter(e=>e.containerId).map(e=>[e.containerId,e]))
 const cells=['<mxCell id="0"/><mxCell id="1" parent="0"/>']
 const groups=new Map()
 for(const e of list){
  if(e.containerId&&ids.has(e.containerId))continue
  let parent='1',ox=0,oy=0
  const frame=native.get(e.id)
  for(const gid of (e.groupIds||[]).slice(frame?1:0).reverse()){
   if(!groups.has(gid)){
    const members=list.filter(a=>a.groupIds?.includes(gid))
    const x=Math.min(...members.map(a=>a.x)),y=Math.min(...members.map(a=>a.y))
    const w=Math.max(...members.map(a=>a.x+a.width))-x,h=Math.max(...members.map(a=>a.y+a.height))-y
    const id='g'+groups.size
    cells.push(`<mxCell id="${id}" parent="${parent}" vertex="1" style="group;"><mxGeometry x="${x-ox}" y="${y-oy}" width="${w}" height="${h}" as="geometry"/></mxCell>`)
    groups.set(gid,{id,x,y})
   }
   const g=groups.get(gid);parent=g.id;ox=g.x;oy=g.y
  }
  const label=labels.get(e.id)||e
  const x=e.x-ox,y=e.y-oy
  let style=`whiteSpace=wrap;html=0;strokeColor=${color(e.strokeColor)};fillColor=${color(e.backgroundColor)};strokeWidth=${e.strokeWidth};opacity=${e.opacity};dashed=${Number(e.strokeStyle!=='solid')};rotation=${e.angle*180/Math.PI};rounded=${Number(!!e.roundness)};fontColor=${label.strokeColor};fontSize=${label.fontSize||16};fontFamily=${font[label.fontFamily]||'Arial'};align=${label.textAlign||'center'};`
  let attrs='vertex="1"',geo=`x="${x}" y="${y}" width="${e.width}" height="${e.height}" as="geometry"/>`
  if(frame)style=frame.style
  else if(e.points?.length){
   attrs='edge="1"'
   const point=([a,b],role)=>`<mxPoint x="${x+a}" y="${y+b}" ${role?'as="'+role+'"':''}/>`
   const pts=e.points
   geo=`relative="1" as="geometry">${point(pts[0],'sourcePoint')}${point(pts.at(-1),'targetPoint')}<Array as="points">${pts.slice(1,-1).map(p=>point(p)).join('')}</Array></mxGeometry>`
   for(const [name,binding] of [['source',e.startBinding],['target',e.endBinding]])if(ids.has(binding?.elementId))attrs+=' '+name+'="'+ids.get(binding.elementId)+'"'
   style+='startArrow='+(e.startArrowhead?'block':'none')+';endArrow='+(e.endArrowhead?'block':'none')+';'
  }else if(e.type==='image'){
   const data=files[e.fileId]?.dataURL
   if(!data)throw Error('An image is missing. Restore it before exporting.')
   style+='shape=image;imageAspect=0;image='+data.replace(';base64,',',')+';'
  }else if(e.type==='text')style='text;'+style+'strokeColor=none;fillColor=none;'
  else style+='shape='+({diamond:'rhombus',ellipse:'ellipse'}[e.type]||'rectangle')+';'
  cells.push(`<mxCell id="${ids.get(e.id)}" parent="${parent}" ${attrs} value="${escape(frame?.label??label.originalText??label.text??e.name)}" style="${escape(style)}"><mxGeometry ${geo}</mxCell>`)
 }
 return '<mxfile host="app.diagrams.net"><diagram name="Canvas Whiteboard" id="board"><mxGraphModel><root>'+cells.join('')+'</root></mxGraphModel></diagram></mxfile>'
}
export function extractDrawioXml(text){
 if(typeof text!=='string')return null
 let raw=text.trim()
 if(!raw||raw.length>32000000||/<!DOCTYPE/i.test(raw))return null
 if(raw.startsWith('{')&&raw.includes('"excalidraw'))return null
 if(/^%3c(mxfile|mxgraphmodel)\b/i.test(raw)){
  try{raw=decodeURIComponent(raw).trim()}catch{return null}
  if(/<!DOCTYPE/i.test(raw))return null
 }
 const mxfile=raw.match(/<mxfile\b[\s\S]*<\/mxfile>/i)
 if(mxfile)return mxfile[0]
 const model=raw.match(/<mxGraphModel\b[\s\S]*<\/mxGraphModel>/i)
 if(model)return model[0]
 const root=raw.match(/<root\b[\s\S]*<mxCell\b[\s\S]*<\/root>/i)
 if(root)return '<mxGraphModel>'+root[0]+'</mxGraphModel>'
 return null
}
function parse(xml){
 if(/<!DOCTYPE/i.test(xml)||xml.length>32000000)throw Error('Unsupported or oversized XML')
 const doc=new DOMParser().parseFromString(xml,'application/xml')
 if(doc.querySelector('parsererror'))throw Error('Invalid draw.io XML')
 return doc
}
export async function inflatePage(value){
 const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0))
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
 const reader=stream.getReader(),chunks=[]
 let size=0
 while(true){
  const {done,value}=await reader.read()
  if(done)break
  if((size+=value.length)>32000000){await reader.cancel();throw Error('Page too large')}
  chunks.push(value)
 }
 return decodeURIComponent(await new Blob(chunks).text())
}
export async function readPages(file,lookup){
 if(file.size>32000000)throw Error('Choose a file under 32 MB')
 const doc=parse(await file.text())
 const pages=[...doc.querySelectorAll('diagram')]
 if(!pages.length&&doc.querySelector('mxGraphModel'))pages.push(doc.documentElement)
 if(!pages.length)throw Error('No draw.io pages found')
 return pages.map((page,i)=>({name:page.getAttribute('name')||'Page '+(i+1),load:async()=>{
  let root=page.querySelector('mxGraphModel > root')
  if(!root){
   const raw=page.textContent.trim()
   root=parse(raw.startsWith('<')?raw:await inflatePage(raw)).querySelector('mxGraphModel > root')
  }
  if(!root)throw Error('Missing diagram data')
  return fromCells([...root.querySelectorAll('mxCell')],lookup)
 }}))
}
const attr=(el,key)=>el?.getAttribute(key)||''
const num=(v,f=0)=>v!==''&&Number.isFinite(+v)?Math.max(-1e6,Math.min(1e6,+v)):f
const paint=(v,d)=>v==='none'?'transparent':/^#[0-9a-f]{3,8}$/i.test(v)?v:d
const textValue=(s,html)=>html?s.replace(/<br\s*\/?>|<\/div>|<\/p>/gi,'\n').replace(/<[^>]*>/g,'').replaceAll('&nbsp;',' ').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&').trim():s
export function fromCells(cells,lookup){
 if(cells.length>5000)throw Error('This page exceeds 5,000 cells')
 const nodes=new Map(),parts=[],files=[]
 let simplified=0
 for(const c of cells){
  const g=c.querySelector('mxGeometry')
  if(!g)continue
  const style=attr(c,'style').replaceAll(';base64,',',').split(';')
  const s=Object.fromEntries(style.map(v=>{const i=v.indexOf('=');return i<0?[v,'1']:[v.slice(0,i),v.slice(i+1)]}))
  const id=attr(c,'id')||attr(c.parentElement,'id')
  const label=textValue(attr(c,'value')||attr(c.parentElement,'label'),s.html==='1')
  nodes.set(id,{id:crypto.randomUUID(),c,g,s,label,parent:attr(c,'parent'),edge:attr(c,'edge')==='1',width:num(attr(g,'width'),100),height:num(attr(g,'height'),50)})
 }
 function locate(n,depth=0){
  if(n.ready)return n
  if(depth>64)throw Error('Invalid group hierarchy')
  const p=nodes.get(n.parent)
  if(p)locate(p,depth+1)
  const rel=attr(n.g,'relative')==='1'&&p&&!n.edge
  n.x=(p?.x||0)+num(attr(n.g,'x'))*(rel?p.width:1)
  n.y=(p?.y||0)+num(attr(n.g,'y'))*(rel?p.height:1)
  n.groupIds=p?[...(p.s.group?[p.id]:[]),...p.groupIds]:[]
  n.ready=true
  return n
 }
 for(const n of nodes.values())locate(n)
 for(const n of [...nodes.values()].sort((a,b)=>Number(a.edge)-Number(b.edge))){
  const {id,x,y,width,height,s,c,g,groupIds,label}=n
  if(s.group)continue
  const base={id,x,y,width,height,groupIds,roughness:0,fillStyle:'solid',angle:num(s.rotation)*Math.PI/180,strokeWidth:Math.max(1,num(s.strokeWidth,1)),strokeStyle:s.dashed==='1'?'dashed':'solid',strokeColor:paint(s.strokeColor,'#27364b'),backgroundColor:paint(s.fillColor,'transparent'),opacity:num(s.opacity,100),roundness:s.rounded==='1'?{type:3}:null}
  const txt={text:label,fontSize:Math.max(6,num(s.fontSize,16)),fontFamily:({'Roboto':22,'Open Sans':23,'Excalifont':5})[s.fontFamily]||21,strokeColor:paint(s.fontColor,'#202938'),textAlign:['left','right'].includes(s.align)?s.align:'center'}
  if(n.edge){
   const point=el=>[x+num(attr(el,'x')),y+num(attr(el,'y'))]
   const ends={}
   function endpoint(key,role){
    const target=nodes.get(attr(c,key))
    if(target){
     if(!target.s.group&&!target.edge)ends[role]={id:target.id}
     return [target.x+target.width/2,target.y+target.height/2]
    }
    return point(g.querySelector('mxPoint[as="'+key+'Point"]'))
   }
   const start=endpoint('source','start'),end=endpoint('target','end')
   const pts=[start,...[...g.querySelectorAll('Array[as="points"] mxPoint')].map(point),end]
   trimEndpoint(start,pts[1],nodes.get(attr(c,'source')))
   trimEndpoint(end,pts.at(-2),nodes.get(attr(c,'target')))
   const arrow=s.endArrow!=='none'||s.startArrow&&s.startArrow!=='none'||Object.keys(ends).length
   parts.push({...base,type:arrow?'arrow':'line',x:start[0],y:start[1],points:pts.map(([a,b])=>[a-start[0],b-start[1]]),...ends,startArrowhead:s.startArrow&&s.startArrow!=='none'?'arrow':null,endArrowhead:s.endArrow==='none'?null:'arrow',...(label?{label:txt}:{})})
   continue
  }
  if(s.text||s.shape==='text'){
   if(label){
    const text=wrapLabel(label,width,txt.fontSize)
    const shift=txt.textAlign==='center'?width/2:txt.textAlign==='right'?width:0
    const top=s.verticalAlign==='top'?y:y+Math.max(0,(height-text.split('\n').length*txt.fontSize*1.25)/2)
    parts.push({...base,type:'text',...txt,text,x:x+shift,y:top})
   }
   continue
  }
  const group=matchGroup(lookup?.groups,s,label)
  if(group){
   const gid=crypto.randomUUID()
   const pieces=groupParts(group,x+width/2,y+height/2,2,width,height,label)
   pieces.forEach((piece,i)=>parts.push({...piece,id:i?crypto.randomUUID():id,groupIds:[gid,...groupIds]}))
   if(group.svg&&!files.some(f=>f.id===group.id)){
    files.push({id:group.id,created:Date.now(),mimeType:'image/svg+xml',dataURL:'data:image/svg+xml;base64,'+btoa(group.svg)})
   }
   continue
  }
  const icon=lookup?.(s.resIcon||s.shape||s.image)
  const image=(icon||s.image)?.match(/^data:image\/(png|jpeg|webp|gif|svg\+xml),([a-z0-9+/=]+)$/i)
  if(image){
   const fileId=crypto.randomUUID(),mimeType='image/'+image[1]
   files.push({id:fileId,created:Date.now(),mimeType,dataURL:'data:'+mimeType+';base64,'+image[2]})
   const badge=s.shape==='label'
   if(badge)parts.push({...base,type:'rectangle',...(label?{label:txt}:{})})
   parts.push({...base,type:'image',fileId,status:'saved',...(badge?{id:crypto.randomUUID(),width:num(s.imageWidth,32),height:num(s.imageHeight,32)}:{})})
   if(label&&!badge)parts.push({type:'text',x,y:y+height,groupIds,...txt})
   continue
  }
  const type=s.ellipse||s.shape==='ellipse'?'ellipse':s.rhombus||s.shape==='rhombus'?'diamond':'rectangle'
  if(s.image||s.shape&&!['rectangle','ellipse','rhombus'].includes(s.shape))simplified++
  const name=label||(type==='rectangle'&&(s.resIcon||s.shape)?.split('.').pop().replaceAll('_',' '))
  parts.push({...base,type,...(name&&name!=='rectangle'?{label:{...txt,text:name,verticalAlign:s.verticalAlign==='top'?'top':'middle'}}:{})})
 }
 if(!parts.length)throw Error('No editable objects on this page')
 return {parts,files,simplified}
}

export function diagramBounds(parts){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
 for(const e of parts){
  const x=Number.isFinite(e.x)?e.x:0,y=Number.isFinite(e.y)?e.y:0
  if(e.points?.length){
   for(const [px,py] of e.points){
    minX=Math.min(minX,x+px);maxX=Math.max(maxX,x+px)
    minY=Math.min(minY,y+py);maxY=Math.max(maxY,y+py)
   }
  }else{
   const w=Number.isFinite(e.width)?e.width:(e.type==='text'?Math.max(40,String(e.text||'').length*(e.fontSize||16)*0.55):100)
   const h=Number.isFinite(e.height)?e.height:(e.type==='text'?Math.max(20,String(e.text||'').split('\n').length*(e.fontSize||16)*1.25):50)
   minX=Math.min(minX,x);maxX=Math.max(maxX,x+w)
   minY=Math.min(minY,y);maxY=Math.max(maxY,y+h)
  }
 }
 if(!Number.isFinite(minX))return {minX:0,minY:0,maxX:200,maxY:120,width:200,height:120}
 return {minX,minY,maxX,maxY,width:Math.max(40,maxX-minX),height:Math.max(40,maxY-minY)}
}

// The skeleton converter cannot bind arrows to images. Resolve the actual
// imported elements first, then connect both sides using native scene bindings.
export function convertDiagram(parts,convert,dx=0,dy=0){
 const links=new Map()
 const skeleton=parts.map(({start,end,...e})=>{
  if(e.type==='arrow')links.set(e.id,{start,end})
  return {...e,x:e.x+dx,y:e.y+dy}
 })
 const elements=convert(skeleton,{regenerateIds:false})
 const byId=new Map(elements.map(e=>[e.id,e]))
 for(const [id,ends] of links){
  const arrow=byId.get(id)
  if(!arrow)continue
  for(const side of ['start','end']){
   const target=byId.get(ends[side]?.id)
   if(!target||target.isDeleted||target.containerId)continue
   arrow[side+'Binding']={elementId:target.id,focus:0,gap:5}
   const refs=target.boundElements||[]
   if(!refs.some(r=>r.id===id))target.boundElements=[...refs,{type:'arrow',id}]
  }
 }
 return elements
}

function trimEndpoint(point,next,target){
 if(!target||target.edge||target.s.group)return
 const dx=next[0]-point[0],dy=next[1]-point[1]
 const factor=Math.max(Math.abs(dx)/(target.width/2+5),Math.abs(dy)/(target.height/2+5))
 if(factor>1){point[0]+=dx/factor;point[1]+=dy/factor}
}
let measure
function wrapLabel(text,width,size){
 if(typeof document==='undefined')return text
 measure??=document.createElement('canvas').getContext('2d')
 measure.font=size+'px Inter, Arial, sans-serif'
 return text.split('\n').map(line=>{
  const lines=['']
  for(const word of line.split(' ')){
   const last=lines.at(-1),next=last?last+' '+word:word
   if(last&&measure.measureText(next).width>width-4)lines.push(word)
   else lines[lines.length-1]=next
  }
  return lines.join('\n')
 }).join('\n')
}
