import {aws} from './aws.js'
import {xml,color} from './network.js'
function loadImage(src){
 return new Promise((resolve,reject)=>{
  let img=new Image()
  img.onload=()=>resolve(img)
  img.onerror=()=>reject(Error('Unable to load diagram image'))
  img.src=src
 })
}
export async function png({svg,w,h}){
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
 try{
  const img=await loadImage(url),canvas=document.createElement('canvas')
  const scale=Math.min(2,8192/Math.max(w,h),Math.sqrt(24000000/(w*h)))
  canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale)
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
  return await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('Image too large')),'image/png'))
 }finally{URL.revokeObjectURL(url)}
}
async function iconData(src){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=80
 canvas.getContext('2d').drawImage(await loadImage(src),0,0,80,80)
 return canvas.toDataURL().replace(';base64,',',')
}
export async function drawio(plan,dark,focus,selected,encode=iconData){
 const {items,edges,w,h}=plan
 const ids=new Map(items.map((b,i)=>[b,'v'+i]))
 const images=new Map()
 const ink=dark?'#f1f5ff':'#172539',bg=dark?'#10141d':'#ffffff'
 let cells='<mxCell id="0"/><mxCell id="1" parent="0"/>'
 for(const b of items){
  const n=b.n,group=b.kind!=='card'
  let title=b.title,style='rounded=1;whiteSpace=wrap;html=0;fontSize=12;align=left;fontColor='+ink+';strokeColor='+color(b)+';'
  style+=group?'container=1;collapsible=0;recursiveResize=0;verticalAlign=top;spacingTop=10;fillColor='+color(b)+';fillOpacity=8;':'fillColor='+(dark?'#192230':'#ffffff')+';'
  if(n){
   const src=aws(n.type,n.kind)
   if(!images.has(src))images.set(src,await encode(src))
   style+='shape=label;imageWidth=32;imageHeight=32;imageAlign=left;imageVerticalAlign=top;spacingLeft=45;spacing=7;image='+images.get(src)+';'
   title=plan.mode==='architecture'?[b.title,b.detail,b.placement].filter(Boolean).join('\n'):n.id+'\n'+(n.cidr||n.type.split('::').pop())
  }else style+='dashed=1;spacingLeft=10;'
  cells+=`<mxCell id="${ids.get(b)}" value="${xml(title).replaceAll('\n','&#10;')}" style="${style}" vertex="1" parent="${ids.get(b.parent)||1}"><mxGeometry x="${Math.round(b.x-(b.parent?.x||0))}" y="${Math.round(b.y-(b.parent?.y||0))}" width="${b.w}" height="${b.h}" as="geometry"/></mxCell>`
 }
 edges.forEach(({from,to,title,inferred},i)=>{
  const active=from.key===selected||to.key===selected
  if(focus&&!active)return
  cells+=`<mxCell id="e${i}" edge="1" parent="1" source="${ids.get(from)}" target="${ids.get(to)}" value="${xml(title)}" style="dashed=${inferred?1:0};edgeStyle=orthogonalEdgeStyle;rounded=1;endArrow=block;strokeColor=${active?'#f28a12':'#8498b5'};fontSize=10;fontColor=${ink};labelBackgroundColor=${bg};"><mxGeometry relative="1" as="geometry"/></mxCell>`
 })
 return `<mxfile host="app.diagrams.net"><diagram id="cloudcanvas" name="CloudCanvas"><mxGraphModel grid="1" pageWidth="${w}" pageHeight="${h}" background="${bg}"><root>${cells}</root></mxGraphModel></diagram></mxfile>`
}
