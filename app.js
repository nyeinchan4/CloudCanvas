import {combinedView} from './combinedView.js'
import {studio} from './studio.js'
import {pdf} from './pdf.js'
import {analyze,stackMap,relatedFiles} from './intelligence.js'
import {demo} from './demo.js'
import {layoutKey,persist,restore,historyStep,resourceAt} from './workspace.js'
import {scan,readTemplate} from './folder.js'
import {createIcons,Cloud,Network,FileText,Blocks,Settings,Upload,CodeXml,ChevronsLeft,ChevronsRight,Search,Play,Maximize,Download,Copy,Folder,Plus,X,Sun,Moon,CircleCheck,GitFork,Pencil,Menu,RefreshCw,Undo2,Redo2,WandSparkles,Map as MapIcon,Expand,Minimize} from 'lucide'
import {parse} from './model'
import {samples} from './samples'
import {architecture,renderArchitecture} from './architecture.js'
import {icon} from './aws'
import {layout,renderGraph} from './network'
import {drawio,png} from './export'
const $=s=>document.querySelector(s),esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icons=()=>createIcons({icons:{Cloud,Network,FileText,Blocks,Settings,Upload,CodeXml,ChevronsLeft,ChevronsRight,Search,Play,Maximize,Download,Copy,Folder,Plus,X,Sun,Moon,CircleCheck,GitFork,Pencil,Menu,RefreshCw,Undo2,Redo2,WandSparkles,Map:MapIcon,Expand,Minimize}})
const btn=(action,i='',txt='',cls='',title=txt)=>`<button class="${cls}" data-action="${action}" title="${esc(title)}" aria-label="${esc(title)}">${i?'<i data-lucide="'+i+'"></i>':''}${esc(txt)}</button>`
let mode='architecture',plan,focus=false,drag=null
const positions=()=>current().positions??={}
let dark=localStorage.theme==='dark',files=Object.entries(samples).map(([name,src])=>({name,src})),idx=0,nodes,id,view='Code',zoom=1,graph,toastTimer
const current=()=>files[idx],modal=$('dialog')
function toast(t){$('output').hidden=false;$('output').textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('output').hidden=true,2600)}
function popup(title,html){modal.classList.remove('studioDialog');modal.classList.toggle('analysis',title==='Template analysis');$('#title').textContent=title;$('#content').innerHTML=html;icons();modal.showModal()}
function openFile(i){
 const next=parse(files[i].src)
 importErrors=[]
 retryPath=null;warning=''
 idx=i;nodes=next;id=nodes.has('AppASG')?'AppASG':nodes.keys().next().value

 mode='architecture'
 live=false;resetCamera();recover();focus=mode!=='dependencies';view='Code';modal.close();document.body.classList.remove('drawer','inspect');render()
}
function list(){
 const q=$('#search').value.toLowerCase()
 $('#list').innerHTML=[...nodes.values()].filter(n=>(n.id+' '+n.type).toLowerCase().includes(q)).map(n=>`<button data-node="${n.id}" class="${n.id===id?'active':''}">${icon(n.type,20,n.kind)}<span><b>${n.id}</b><small>${n.type}</small></span></button>`).join('')||'<p>No matching resources</p>'
}
let root,entries=[],busy=false,warning='',reselect=false,retryPath
const fallback=document.createElement('input')
fallback.type='file';fallback.webkitdirectory=true
fallback.onchange=()=>{
 const files=Array.from(fallback.files)
 const name=files[0]?.webkitRelativePath.split('/')[0];if(name)loadFolder({files,name},reselect&&root?.name===name)
}
function controls(){
 return '<div class="folderActions">'+btn('folder','folder','Open folder','border')+'<button class="border" data-action="refresh" '+(!root||busy?'disabled':'')+' title="Refresh folder and reload the selected template"><i data-lucide="refresh-cw"></i>Refresh</button></div>'
}
function directory(){
 if(!root)return ''
 return '<div class="directory"><b>'+esc(root.name)+' ('+entries.length+')</b>'+
 (warning?'<p role="alert">'+esc(warning)+'</p>':'')+
 (entries.map(({path},i)=>btn('entry'+i,'file-text',path,path===current().path?'active':'')).join('')||'<small>No YAML or JSON files found</small>')+'</div>'
}
function chooseFolder(){
 reselect=false
 modal.close()
 if(!window.showDirectoryPicker){fallback.value='';fallback.click();return}
 window.showDirectoryPicker({mode:'read'}).then(dir=>loadFolder(dir,false)).catch(e=>{
  if(e.name!=='AbortError')popup('Folder access unavailable','<p>Choose a folder snapshot instead. You will need to select it again to refresh.</p>'+btn('snapshot','folder','Choose folder','primary'))
 })
}
async function loadFolder(dir,refresh,chosen){
 if(busy)return
 busy=true
 const old=current()
 try{
  const next=chosen?entries:await scan(dir)
  const path=chosen?.path||(refresh?(retryPath||old.path):null)
  const entry=path?next.find(e=>e.path===path):refresh?null:next[0]
  if(current()!==old)return
  root=dir;entries=next;warning='';retryPath=entry?.path||path
  if(!refresh&&!chosen){
   files=files.filter(f=>!f.path)
   if(old.path){files.push({...old,path:undefined,snapshot:true});idx=files.length-1}
   else idx=files.indexOf(old)
  }
  if(entry||path){
   const i=files.findIndex(f=>f.path===entry?.path)
   const updated=await readTemplate(entry,files[i])
   if(!current().snapshot&&current()!==old)return
   if(current().snapshot&&i===-1)files.splice(idx,1)
   if(i===-1)files.push(updated.file)
   else files[i]=updated.file
   retryPath=null
   if(refresh&&old.path===entry.path&&mode!=='architecture'){
    nodes=updated.nodes
    if(!nodes.has(id))id=nodes.keys().next().value
   }else openFile(i===-1?files.length-1:i)
  }
  if(!chosen)toast((refresh?'Refreshed':'Opened')+' · '+next.length+' files')
 }catch(e){
  warning=(retryPath||dir.name)+' — '+e.message
  if(e.name==='NotAllowedError')warning='Access expired. Open the folder again.'
 }finally{
  busy=false;render();
  (warning?$('#left .directory p'):$('#left .directory .active'))?.scrollIntoView({block:'nearest'})
 }
}

const fileRows=(examples)=>files.map((f,i)=>!f.path&&((i===1||i===2)===examples)?btn('file'+i,'file-text',f.name,i===idx?'active':''):'').join('')
// Analysis operates on the same parsed document as the diagram.
const cache=new WeakMap()
function analysis(){
 if(!cache.has(nodes))cache.set(nodes,analyze(nodes))
 return cache.get(nodes)
}
const labelFile=f=>f.path||f.name
let importErrors=[],activeMap,batchNumber=0
const stackSet=()=>relatedFiles(files,current(),entries)
const uploadGroup=()=>current().batch&&!current().demo?current().batch:'uploads'
const quantity=(count,noun)=>count+' '+noun+(count===1?'':'s')
function inspectCode(key){
 modal.close()
 if(document.body.classList.contains('wide'))wide(false)
 if(nodes.has(key)){
  view='Code';select(key)
  if(mode==='architecture')changeMode('dependencies')
  reveal()
 }
}
function showAnalysis(tab='checks'){
 const info=analysis(),{findings,sections}=info
 const errors=findings.filter(f=>f.level==='Error').length
 const security=findings.filter(f=>f.level==='Security').length
 const tabs=[['checks','Checks',findings.length-security],['security','Security',security],['sections','Sections',Object.values(sections).flat().length],['sam','SAM',info.sam.length],['stacks','Stacks',stackSet().length]]
 let body=''
 const finding=f=>'<div class="finding"><span class="level '+f.level+'">'+f.level+'</span><div>'+(f.id?btn('jump:'+f.id,'',f.id,'link'):f.section?'<b>'+esc(f.section)+'</b>':'')+'<div>'+esc(f.message)+'</div></div></div>'
 if(tab==='checks'||tab==='security'){
  const filtered=findings.filter(f=>(f.level==='Security')===(tab==='security'))
  const warning=current().problem?'<p class="failed">Invalid draft. The results below describe the last valid template.</p>':''
  body=warning+'<div class="summary">'+(tab==='checks'?'<b>'+quantity(errors,'error')+' · '+(filtered.length-errors)+' to review</b><small>Local schema, references and dependency cycles</small>':'<b>'+security+' security recommendation'+(security===1?'':'s')+'</b><small>Review literal settings for storage, credentials, access policies and ingress.</small>')+'</div>'
  body+=filtered.map(finding).join('')||'<div class="empty">No findings from these local checks.</div>'
  body+='<p class="note">'+(tab==='checks'?'Uses bundled AWS CDK property metadata. Intrinsic values, conditional branches, service rules and transforms may require AWS validation.':'These checks do not evaluate effective permissions, account settings or network reachability.')+'</p>'
 }else if(tab==='sections'){
  body=Object.entries(sections).map(([key,items])=>{
   const map=nodes.document.get(key,true)
   return '<details class="part" '+(items.length?'open':'')+'><summary>'+key+' · '+items.length+'</summary>'+items.map(([name,v],i)=>{
    const pair=map.items[i]
    const raw=current().src.slice(pair.key.range[0],pair.value?.range?.[1]??pair.key.range[1]).trimEnd()
    const links=new Set()
    raw.replace(/!Ref\s+(\w+)|!GetAtt\s+(\w+)|"Ref"\s*:\s*"(\w+)"|\$\{(\w+)/g,(_,a,b,c,d)=>{const k=a||b||c||d;if(nodes.has(k))links.add(k)})
    if(key==='Parameters')for(const n of nodes.values())if(n.external.some(e=>e.id===name))links.add(n.id)
    return '<details class="entry"><summary>'+esc(name)+'</summary><pre>'+esc(raw)+'</pre>'+[...links].map(k=>btn('jump:'+k,'',k,'link')).join(' ')+'</details>'
   }).join('')+'</details>'
  }).join('')
 }else if(tab==='sam'){
  body='<div class="summary"><b>'+(info.isSAM?'AWS SAM transform declared':'SAM transform absent')+'</b><small>Preview of declared resources with Globals applied. Generated AWS resources are not expanded.</small></div>'
  body+=info.sam.map(s=>'<div class="samItem">'+btn('jump:'+s.id,'',s.id,'link')+' · '+esc(s.kind)+s.events.map(([name,e])=>'<p>'+esc(name)+' → '+esc(e?.Type||'Event')+' '+esc(e?.Properties?.Method||'')+' '+esc(e?.Properties?.Path||'')+'</p>').join('')+'<details class="entry"><summary>Effective properties</summary><pre>'+esc(JSON.stringify(s.props,null,2))+'</pre></details></div>').join('')||'<div class="empty">No SAM resources in this file.</div>'+btn('demo','blocks','Explore SAM example','border')
 }else body=stackView()
 modal.classList.add('analysis')
 popup('Template analysis','<div class="analysisFile">'+esc(labelFile(current()))+'</div><div class="analysisTabs">'+tabs.map(([key,t,n])=>btn('analysis:'+key,'',t+' ('+n+')',tab===key?'on':'')).join('')+'</div><div class="results">'+body+'</div>')
 $('#content .results').scrollTop=0
}
function stackView(){
 const m=activeMap=stackMap(stackSet())
 const card=(s,detail)=>'<button data-action="stack:'+s.i+'" class="stackCard">'+icon('AWS::CloudFormation::Stack',27)+'<span><b>'+esc(labelFile(s.file))+'</b><small>'+esc(detail)+'</small></span></button>'
 let body='<div class="stackActions">'+btn('upload','upload','Import files','primary')+(root?btn('bulk','folder','Load folder','border'):'')+btn('demo','blocks','Try example','border')+'</div>'
 if(m.stacks.length>1){
  body+='<div class="mergeSetup">'+btn('combine','network','Show together','primary')+'<p>Select files and check the inferred stack names. Imports use parameter defaults. Changes apply locally.</p>'+m.stacks.map(s=>'<div><label><input type="checkbox" data-include="'+s.i+'" '+(s.error?'disabled':'checked')+'>'+esc(labelFile(s.file))+'</label><input data-alias="'+s.i+'" aria-label="Stack name for '+esc(labelFile(s.file))+'" value="'+esc(s.alias)+'"></div>').join('')+'<small role="alert"></small></div>'
 }
 body+='<p class="note">Arrows point to a nested template or the producer of an export. Select either file to open its resources. Matching uses local paths, unique filenames and export names.</p>'
 body+=importErrors.map(e=>'<p class="failed">'+esc(e)+'</p>').join('')
 body+='<div class="summary"><b>'+quantity(m.stacks.length,'template')+' · '+quantity(m.edges.length,'connection')+'</b></div>'
 for(const edge of m.edges){
  const {from,to,kind,label,id,detail}=edge
  body+='<div class="connection">'+card(from,id||'Output')+'<div><small>'+kind+'</small><svg viewBox="0 0 100 10" width="100%" height="12"><path d="M1 5H98 M92 1L98 5L92 9" stroke="currentColor" fill="none" stroke-width="1.6"/></svg><b>'+esc(label)+'</b></div>'+card(to,kind==='Nested'?'Child stack':'Output · '+detail)+'</div>'
 }
 for(const issue of m.issues)body+='<div class="failed">'+esc(labelFile(issue.from.file))+' · '+esc(issue.kind)+' · '+esc(issue.label)+' — '+esc(issue.message)+'</div>'
 body+='<div class="stackGrid">'+m.stacks.map(s=>card(s,s.error||quantity(s.nodes.size,'resource')+' · '+quantity(s.findings.length,'finding'))).join('')+'</div>'
 return body
}
function showCombined(){
 const chosen=activeMap.stacks.filter(s=>$('#content [data-include="'+s.i+'"]').checked)
 const fail=msg=>$('.mergeSetup small').textContent=msg
 if(chosen.length<2)return fail('Select at least two templates.')
 if(chosen.reduce((sum,s)=>sum+s.nodes.size,0)>300)return fail('Choose up to 300 resources for a combined diagram.')
 for(const s of chosen)s.file.stackName=$('#content [data-alias="'+s.i+'"]').value.trim()
 const map=stackMap(chosen.map(s=>s.file))
 modal.close()
 combinedView(map,dark,n=>{openFile(files.indexOf(n.file));select(n.logicalId)},()=>showAnalysis('stacks'))
}
function demoStacks(){
 let group=demo.map(d=>files.find(f=>f.demo&&d.name===f.name&&d.src===f.src)||{...d,demo:true,batch:'example'})
 for(const f of group)if(!files.includes(f))files.push(f)
 importErrors=[];openFile(files.indexOf(group[0]));showAnalysis('stacks')
}
async function multiple(sources,folder=false){
 importErrors=[]
 const valid=[],batch='import'+(++batchNumber)
 for(const source of sources){
  try{
   const f=folder?await source.read():source
   if(f.size>1000000)throw Error('Exceeds 1 MB.')
   const src=await f.text()
   parse(src)
   const file={name:f.name,src,batch}
   if(folder)file.path=source.path
   valid.push(file)
  }catch(e){importErrors.push((source.path||source.name)+' — '+e.message)}
 }
 if(valid.length){
  if(folder)files=files.filter(f=>!f.path)
  const first=files.length
  const errors=importErrors;files.push(...valid);openFile(first);importErrors=errors
 }
 showAnalysis('stacks')
}
modal.addEventListener('close',()=>{if(!modal.open)modal.classList.remove('analysis')})

function render(keepEditor=false){
 document.body.classList.toggle("editing",live)
 document.body.classList.toggle('dark',dark)
 $('nav').innerHTML=btn('home','network','Visualizer','on')+btn('design','blocks','Designer')+btn('compare','git-fork','Compare')+btn('analysis:checks','circle-check','Analyze')+btn('analysis:stacks','git-fork','Stacks')+btn('files','file-text','Templates')+btn('examples','blocks','Examples')+btn('settings','settings','Settings')+btn('theme',dark?'sun':'moon','','','Switch theme')
 $('#left').innerHTML=`<h3>Template &amp; Resources ${btn('left','chevrons-left','','','Collapse resources')}</h3>
 <div class="actions">${btn('upload','upload','Upload files','primary')}${btn('paste','code-xml','Paste code','border')}</div>
 ${controls()}<div class="panel browser">${directory()}<b>Template</b><button class="file border" data-action="edit"><i data-lucide="file-text"></i><span><b>${esc(current().name)}</b><small>${(new Blob([current().src]).size/1024).toFixed(1)} KB</small></span><i data-lucide="pencil"></i></button>
 <details ${root?'':'open'}><summary><i data-lucide="folder"></i> Templates (${files.filter(f=>!f.path).length-2})</summary>${fileRows(false)}</details>
 <details ${root?'':'open'}><summary><i data-lucide="folder"></i> Examples</summary>${fileRows(true)}</details></div>
 <div class="panel resources"><b>Resources (${nodes.size})</b><label><i data-lucide="search"></i><input id="search" placeholder="Search resources…" aria-label="Search resources"></label><div id="list"></div></div>`
 const count=analysis().findings.length
 $('#search').oninput=list;list()
 $('#left h3').insertAdjacentHTML('afterend','<button class="analysisBadge" data-action="analysis:checks"><i data-lucide="circle-check"></i>Template analysis <b>'+count+' finding'+(count===1?'':'s')+'</b></button>')
 $('#tabs').innerHTML=btn('left','menu','','showLeft','Show resources')+btn('edit','',current().name,'tab','Edit template')+btn('paste','plus','','','New template')+'<span></span><div id="tools"></div>'+btn('right','chevrons-right','','showRight','Show inspector')
 $('#bar').innerHTML=btn('visual','play','Visualize','primary','Fit and redraw diagram')+'<strong title="Syntax and resource structure checked"><i data-lucide="circle-check"></i>Template parsed</strong><small>'+nodes.size+' resources · '+[...nodes.values()].reduce((s,n)=>s+n.deps.size,0)+' relationships</small><span></span>'+'<select aria-label="Zoom">'+[50,75,100,125,150,200,300,500].map(x=>'<option '+(zoom*100===x?'selected':'')+'>'+x+'%</option>').join('')+'</select>'+btn('fit','maximize','Fit','border')+btn('export','download','Export','border')
 $('select').onchange=e=>{zoomTo(parseInt(e.target.value)/100)}
 let switcher=$('#switcher')
 if(!switcher){switcher=document.createElement('div');switcher.id='switcher';$('#bar').after(switcher)}
 switcher.innerHTML=btn('architecture','','Architecture',mode==='architecture'?'on':'')+btn('network','network','Network',mode==='network'?'on':'')+btn('dependencies','git-fork','Dependencies',mode==='dependencies'?'on':'')+'<span></span>'+(mode==='architecture'?btn('reset','','Reset','','Reset positions'):btn('focus','',focus?'Selected links':'All links',focus?'active':'','Toggle selected connections')+btn('reset','','Reset','','Reset positions'))
 if(mode==='architecture'){
  plan=architecture(nodes,positions().architecture)
  if(!plan.visible.has(id)){id=plan.cards[0].key;list()}
 }
 if(!keepEditor)inspect();draw(mode==='architecture');toolbar();icons()
}
function draw(reuse=false){
 if(!reuse)plan=mode==='architecture'?architecture(nodes,positions()[mode],drag?.moved?drag.key:null):layout(nodes,mode,positions()[mode],drag?.moved?drag.key:null)
 graph=mode==='architecture'?renderArchitecture(plan,id,dark):renderGraph(plan,id,dark,focus)
 $('#canvas').innerHTML=graph.svg
 resize()
}
let panX=0,panY=0,panning,spaceHeld=false,scale=1,showMap=null
const canvas=$('#canvas')
const mini=document.createElement('div')
mini.id='mini';mini.title='Click or drag to navigate';canvas.after(mini)
function resetCamera(){
 panX=panY=0;zoom=1
}
function resize(){
 if(!graph||!canvas.firstChild)return
 const w=canvas.clientWidth,h=canvas.clientHeight
 if(!w||!h)return
 scale=drag?.scale||Math.min(w/graph.w,h/graph.h)*zoom
 const width=graph.w*scale,height=graph.h*scale
 const x=(w-width)/2+panX,y=(h-height)/2+panY
 Object.assign(canvas.firstChild.style,{width:width+'px',height:height+'px',transform:'translate('+x+'px,'+y+'px)'})
 const select=$('#bar select')
 if(select){
  const value=Math.round(zoom*100)+'%'
  const tmp=select.querySelector('[data-temp]')
  if(tmp)tmp.remove()
  if(![...select.options].some(o=>o.value===value)){const opt=new Option(value,value);opt.dataset.temp='';select.add(opt)}
  select.value=value
 }
 mini.hidden=!plan||showMap===false||(showMap===null&&zoom===1&&!panX&&!panY)
 if(mini.hidden)return
 const r=Math.min(150/graph.w,98/graph.h)
 mini.innerHTML='<svg width="'+graph.w*r+'" height="'+graph.h*r+'" viewBox="0 0 '+graph.w+' '+graph.h+'">'+plan.items.map(b=>'<rect x="'+b.x+'" y="'+b.y+'" width="'+b.w+'" height="'+b.h+'" fill="'+(b.key===id?'#ff8000':b.kind==='card'?'#7295b7':'#8a66c3')+'" opacity="'+(b.key===id||b.kind==='card'?1:.22)+'"/>').join('')+'<rect x="'+(-x/scale)+'" y="'+(-y/scale)+'" width="'+w/scale+'" height="'+h/scale+'" fill="#ff9c0014" stroke="#ff8b00" stroke-width="'+2/r+'"/></svg>'
}
function miniPan(e){
 const r=mini.firstChild.getBoundingClientRect()
 panX=(.5-(e.clientX-r.left)/r.width)*graph.w*scale
 panY=(.5-(e.clientY-r.top)/r.height)*graph.h*scale
 resize()
}
mini.onpointerdown=e=>{mini.setPointerCapture(e.pointerId);miniPan(e)}
mini.onpointermove=e=>{if(mini.hasPointerCapture(e.pointerId))miniPan(e)}
function zoomTo(value,x=0,y=0){
 const z=Math.min(Math.max(16,2*graph.h/canvas.clientHeight),Math.max(.15,value))
 panX=x-(x-panX)*z/zoom;panY=y-(y-panY)*z/zoom;zoom=z;resize()
}
canvas.addEventListener('wheel',e=>{
 e.preventDefault()
 if(drag)return
 const r=canvas.getBoundingClientRect()
 zoomTo(zoom*Math.exp(-Math.sign(e.deltaY)*.145),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
},{passive:false})
function reveal(){
 const element=canvas.querySelector('[data-node="'+id+'"]')
 if(!element)return
 const b=element.getBoundingClientRect(),r=canvas.getBoundingClientRect()
 if(b.left<r.left||b.right>r.right||b.top<r.top||b.bottom>r.bottom){
  panX+=r.left+r.width/2-b.left-Math.min(b.width,r.width)/2
  panY+=r.top+r.height/2-b.top-Math.min(b.height,r.height)/2;resize()
 }
}
function snapshot(){
 return {positions:structuredClone(positions()),mode,src:current().src,id}
}
function remember(){
 try{persist(localStorage,layoutKey(current(),nodes,current().path?root?.name:''),positions(),mode)}
 catch{toast('Browser storage unavailable. Layout kept for this session.')}
}
function recover(){
 const file=current()
 if(file.positions)return
 try{
  const keys=layout(nodes,'network').items.map(b=>b.key)
  const saved=restore(localStorage,layoutKey(file,nodes,file.path?root?.name:''),keys)
  if(saved)file.positions=saved.positions
 }catch{}
}
function undo(dir){
 const file=current(),s=historyStep(file,snapshot(),dir)
 if(!s)return
 file.positions=s.positions;file.src=s.src;file.draft=undefined;file.problem=''
 nodes=parse(s.src);id=s.id;mode=s.mode
 resetCamera();remember();render()
}
function toolbar(){
 const file=current()
 $('#tools').innerHTML=btn('undo','undo-2','','','Undo (Ctrl+Z)')+btn('redo','redo-2','','','Redo (Ctrl+Shift+Z)')+btn('auto','wand-sparkles','','','Auto layout')+btn('map','map','','','Toggle mini-map')+btn('full',document.body.classList.contains('wide')?'minimize':'expand','','','Fullscreen canvas')+btn('live','code-xml','Live editor',live?'active':'border')
 for(const [key,disabled] of Object.entries({undo:!file.past?.length,redo:!file.future?.length,auto:!plan,map:!plan}))$('#tools [data-action="'+key+'"]').disabled=disabled
}
function autoLayout(){
 if(!plan)return
 historyStep(current(),snapshot(),0);delete positions()[mode];resetCamera();remember();render()
}
function wide(on){
 document.body.classList.toggle('wide',on)
 toolbar();icons()
 if(on)document.documentElement.requestFullscreen?.().catch(()=>{})
 else if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
}
document.addEventListener('fullscreenchange',()=>{
 if(!document.fullscreenElement){document.body.classList.remove('wide');toolbar();icons()}
})
canvas.onpointerdown=e=>{
 const target=e.target.closest('[data-move]')
 if(e.button===1||spaceHeld||(!target&&!e.target.closest('[data-node]'))){
  panning={x:e.clientX-panX,y:e.clientY-panY};canvas.setPointerCapture(e.pointerId);canvas.classList.add('moving');return
 }
 if(!target||!plan||e.button!==0)return
 const key=target.dataset.move,b=plan.items.find(i=>i.key===key)
 const offsets=positions()[mode]??=Object.create(null)
 drag={before:snapshot(),key,b,offsets,prev:[b.dx-(b.parent?.dx||0),b.dy-(b.parent?.dy||0)],x:e.clientX,y:e.clientY,scale:canvas.firstChild.getBoundingClientRect().width/graph.w,pointer:e.pointerId}
}
canvas.onpointermove=e=>{
 if(panning){panX=e.clientX-panning.x;panY=e.clientY-panning.y;resize();return}
 if(!drag||drag.pointer!==e.pointerId)return
 const d=drag,x=e.clientX-d.x,y=e.clientY-d.y
 if(!d.moved&&Math.hypot(x,y)<4)return
 if(!d.moved){canvas.setPointerCapture(e.pointerId);d.moved=true;canvas.classList.add('moving')}
 let {b,prev}=d
 const minX=b.parent?b.parent.x+4:8,minY=b.parent?b.parent.y+(b.parent.kind==='subnet'?60:30):42
 const maxX=b.parent?b.parent.x+b.parent.w-b.w-4:Infinity,maxY=b.parent?b.parent.y+b.parent.h-b.h-4:Infinity
 d.offsets[d.key]=[prev[0]+Math.max(minX-b.x,Math.min(maxX-b.x,x/d.scale)),prev[1]+Math.max(minY-b.y,Math.min(maxY-b.y,y/d.scale))]
 draw()
}
canvas.onpointerup=canvas.onpointercancel=e=>{
 if(panning){panning=null;canvas.classList.remove("moving");return}
 if(drag?.moved){
  historyStep(current(),drag.before,0);remember();toolbar()
  canvas.classList.remove('moving')
  if(drag.b.n)id=drag.key
  list();inspect();icons()
 }
 const moved=drag?.moved;drag=null;if(moved)draw()
}
function changeMode(m){
 if(m==='architecture')live=false
 mode=m;focus=m!=='dependencies';resetCamera();remember();render()
}
new ResizeObserver(resize).observe($('#canvas'))
function highlight(code){
 return code.split('\n').map((line,i)=>'<div><em>'+(i+1)+'</em>'+esc(line).replace(/^(\s*[- ]*[^:]+:)/,'<b>$1</b>').replace(/(!\w+|AWS::[\w:]+)/g,'<u>$1</u>')+'</div>').join('')
}
function relations(n){
 const rows=items=>items.map(l=>'<div>'+(l.kind?'<b>'+esc(l.kind)+' · '+esc(l.id)+'</b>':'<button class="link" data-node="'+l.id+'">'+l.id+'</button>')+'<small>'+esc(l.via)+' · '+esc(l.path)+'</small></div>').join('')||'—'
 const incoming=[...n.refs].flatMap(key=>nodes.get(key).links.filter(l=>l.id===id).map(l=>({...l,id:key})))
 return '<div class="relations"><b>Depends on</b>'+rows(n.links)+'<b>Referenced by</b>'+rows(incoming)+(n.external.length?'<b>External references</b>'+rows(n.external):'')+'</div>'
}
let live=false
function toggleLive(){
 if(!live&&current().path){
  const source=current()
  files.push({name:'Copy of '+source.name,src:source.src,batch:'uploads',positions:structuredClone(positions())});idx=files.length-1
  toast('Editing a browser copy. Your local file stays unchanged.')
 }
 live=!live
 if(live){
  document.body.classList.remove('noRight','drawer')
  document.body.classList.add('inspect')
  if(mode==='architecture'){mode='network';resetCamera()}
 }
 render()
 if(live)markSource()
}
function shadeSource(){
 const editor=$('#liveCode'),n=nodes.get(id)
 if(!editor||!n)return
 const first=editor.value.slice(0,n.start).split('\n').length-1
 const lines=editor.value.slice(n.start,n.end).trimEnd().split('\n').length
 editor.style.backgroundImage=current().problem?'none':'linear-gradient(#f59e0b24,#f59e0b24)'
 editor.style.backgroundSize='100% '+(lines*19)+'px'
 editor.style.backgroundPosition='0 '+(10+first*19-editor.scrollTop)+'px'
}
function markSource(){
 const editor=$('#liveCode'),n=nodes.get(id)
 if(!editor||current().problem||!n)return
 editor.setSelectionRange(n.start,n.end)
 editor.scrollTop=Math.max(0,(editor.value.slice(0,n.start).split('\n').length-4)*19)
 editor.scrollLeft=0;shadeSource()
 $('#liveID').textContent=id
}
function showLive(){
 const file=current()
 $('#right').innerHTML='<h3>Live editor '+btn('live','x','','','Close editor')+'</h3><div class="liveHead"><b id="liveID">'+id+'</b>'+btn('source','download','Save copy','border')+'</div><div class="codeArea"><div id="numbers"></div><textarea id="liveCode" aria-label="Live template code" wrap="off" spellcheck="false"></textarea></div><div id="message" role="status"></div>'
 const editor=$('#liveCode')
 editor.value=file.draft??file.src
 function status(){
  $('#numbers').textContent=Array.from({length:editor.value.split('\n').length},(_,i)=>i+1).join('\n')
  $('#numbers').scrollTop=editor.scrollTop
  $('#message').classList.toggle('problem',!!file.problem)
  $('#message').textContent=file.problem?'Showing last valid diagram · '+file.problem:'Live · Click a resource or its code to navigate'
  $('#bar strong').innerHTML=file.problem?'Last valid diagram':'Template parsed'
  $('#right [data-action="source"]').disabled=!!file.problem
 }
 status()
 editor.onscroll=()=>{$('#numbers').scrollTop=editor.scrollTop;shadeSource()}
 function follow(){
  if(file.problem)return
  const key=resourceAt(nodes,editor.selectionStart)
  if(key&&key!==id){id=key;list();draw(true);reveal();shadeSource();$('#liveID').textContent=key}
 }
 editor.onclick=follow;editor.onkeyup=follow
 editor.oninput=()=>{
  file.draft=editor.value
  try{
   const next=parse(file.draft)
   if(file.src!==file.draft)historyStep(file,snapshot(),0)
   file.src=file.draft;file.problem='';nodes=next
   id=resourceAt(nodes,editor.selectionStart)|| (nodes.has(id)?id:nodes.keys().next().value)
   const start=editor.selectionStart,end=editor.selectionEnd,top=editor.scrollTop,left=editor.scrollLeft
   // Keep the editor mounted to preserve selection, IME and native undo.
   render(true)
   editor.setSelectionRange(start,end);editor.scrollTop=top;editor.scrollLeft=left
   $('#liveID').textContent=id;remember()
  }catch(err){file.problem=err.message}
  status();shadeSource()
 }
 markSource()
}

function inspect(){
 if(live)return showLive()
 const n=nodes.get(id),links=set=>[...set].map(x=>'<button class="link" data-node="'+x+'">'+x+'</button>').join(', ')||'—'
 const rows=[['Type',n.type],['Logical ID',id],...(n.kind?[['Subnet label',n.kind+' · '+(n.hint?'from name':'from route')]]:[]),['Dependencies',links(n.deps)],['Referenced by',links(n.refs)]]
 $('#right').innerHTML=`<h3>Selected Resource ${btn('right','chevrons-right','','','Collapse inspector')}</h3><div class="identity">${icon(n.type,34,n.kind)}<span><b>${id}</b><small>${n.type}</small></span><strong>Selected</strong></div><div class="views">${['Properties','Code','Relationships'].map((v,i)=>btn('view'+i,'',v+(i===2?' ('+(n.deps.size+n.refs.size)+')':''),view===v?'on':'')).join('')}</div>
 <div class="box"><h3>${view==='Code'?'CloudFormation ('+(n.json?'JSON':'YAML')+')':view}${view==='Relationships'?'':btn('copy','copy','Copy','border')}</h3>
 ${view==='Relationships'?relations(n):'<pre>'+highlight(view==='Code'?n.code:n.props)+'</pre>'}</div>
 <div class="info"><h3>Resource Information</h3>${rows.map(([k,v])=>'<div><b>'+k+'</b><span>'+v+'</span></div>').join('')}</div>`
}
function select(key){
 id=key;document.body.classList.remove('drawer');document.body.classList.add('inspect');document.body.classList.remove('noRight')
 if(mode==='architecture'&&![...document.querySelectorAll('#canvas [data-node]')].some(e=>e.dataset.node===id)){mode='network';render()}
 else{list();inspect();draw(true);icons()}
 reveal();if(live)markSource()
}
function editor(edit=false,src='',name='template.yaml'){
 popup(edit?(current().path?'Edit a local copy':'Edit template'):'Paste CloudFormation code','<input id="filename" aria-label="Filename" value="'+esc(edit?current().name:name)+'"><textarea spellcheck="false" aria-label="CloudFormation code" placeholder="Resources:…"></textarea><p id="error"></p>'+btn(edit?'apply':'add','play','Visualize','primary'))
 $('#content textarea').value=edit?current().src:src;$('#content textarea').focus()
}
function save(edit){
 let src=$('#content textarea').value,name=$('#filename').value.trim()||'template.yaml'
 try{parse(src);if(edit&&!current().path){const old=current();files[idx]={name,src,batch:old.demo?'uploads':old.batch}}else {files.push({name,src,batch:uploadGroup()})}openFile(edit&&!current().path?idx:files.length-1)}
 catch(e){$('#error').textContent=e.message}
}
$('input[type=file]').onchange=async e=>{
 const selected=Array.from(e.target.files)
 let f=selected[0];if(!f)return;e.target.value=''
 if(selected.length>1)return multiple(selected)
 if(f.size>1000000)return toast('File too large. Choose up to 1 MB.')
 let src=await f.text()
 try{parse(src);const newFile={name:f.name,src,batch:uploadGroup()};files.push(newFile);importErrors=[];openFile(files.length-1)}
 catch(err){editor(false,src,f.name);$('#error').textContent=err.message}
}
function download(svg){
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([svg?graph.svg:current().src],{type:svg?'image/svg+xml':'text/plain'}));a.download=svg?'cloudcanvas.svg':current().name.replace(/[^a-z0-9_.-]/gi,'_').replace(/(?<!\.yaml|\.yml|\.json)$/i,'.yaml');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);modal.close()
}
async function exportFile(kind){
 try{
  const blob=kind==='pdf'?await pdf(graph,current().name,nodes.size,[...nodes.values()].reduce((s,n)=>s+n.deps.size,0)):kind==='png'?await png(graph):new Blob([await drawio(plan,dark,mode!=='architecture'&&focus,id)],{type:'application/xml'})
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='cloudcanvas.'+kind;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);modal.close()
 }catch(err){$('#content').textContent=err.message}
}
const actions={
 ...studio({file:current,files:()=>files,popup,resize,open:(name,src)=>{files.push({name,src,batch:'uploads'});openFile(files.length-1)}}),
 pdf:()=>exportFile('pdf'),
 combine:showCombined,demo:demoStacks,bulk:()=>multiple(entries,true),
 live:toggleLive,undo:()=>undo(-1),redo:()=>undo(1),map:()=>{showMap=mini.hidden;resize()},auto:autoLayout,full:()=>wide(!document.body.classList.contains('wide')),
 folder:chooseFolder,snapshot:()=>{modal.close();fallback.value='';fallback.click()},
 refresh:()=>{modal.close();if(root.files){reselect=true;actions.snapshot()}else loadFolder(root,true)},
 network:()=>changeMode('network'),dependencies:()=>changeMode('dependencies'),architecture:()=>changeMode('architecture'),
 focus:()=>{focus=!focus;render()},reset:autoLayout,
 png:()=>exportFile('png'),drawio:()=>exportFile('drawio'),
 home:()=>document.body.classList.remove('drawer','inspect'),files:()=>popup('Templates',controls()+directory()+fileRows(false)+btn('upload','upload','Upload files','primary')),examples:()=>popup('Examples',btn('sample','network','Two-zone architecture')+fileRows(true)+'<p>Illustrative templates for visualization only. Architecture shows inferred service relationships. Choose Dependencies for template references.</p>'),
 sample:()=>{if(files[0].src===samples['infrastructure.yaml'])openFile(0);else{files.push({name:'infrastructure.yaml',src:samples['infrastructure.yaml']});openFile(files.length-1)}},
 theme:()=>{dark=!dark;localStorage.theme=dark?'dark':'light';modal.close();render()},
 settings:()=>popup('Settings',btn('theme',dark?'sun':'moon','Switch to '+(dark?'light':'dark')+' mode','border')+'<p>Drag cards within their groups. Architecture hides supporting resources. Choose Network to see them. Scroll to zoom. Drag empty space or hold Space to pan. Layouts are saved on this browser. Export edited templates before leaving. Folder updates require Refresh.</p><p>Analyze checks a bundled property specification, references and security patterns. No AWS account is connected.</p>'),
 upload:()=>{modal.close();$('input[type=file]').click()},paste:()=>editor(),edit:()=>editor(true),apply:()=>save(true),add:()=>save(false),
 fit:()=>{resetCamera();resize()},visual:()=>{actions.fit();draw();toast('Diagram updated')},
 export:()=>popup('Export',btn('pdf','download','PDF diagram (.pdf)')+btn('png','download','PNG image (.png)')+btn('svg','download','Vector diagram (.svg)')+btn('drawio','blocks','Editable diagram (.drawio)')+btn('source','file-text','Original template')),svg:()=>download(true),source:()=>download(false),
 copy:async()=>{try{await navigator.clipboard.writeText(view==='Code'?nodes.get(id).code:nodes.get(id).props);toast('Copied')}catch{toast('Clipboard unavailable. Select code to copy.')}},
 left:()=>document.body.classList.toggle(innerWidth<=1050?'drawer':'noLeft'),right:()=>document.body.classList.toggle(innerWidth<=760?'inspect':'noRight')
}
document.onclick=e=>{
 const el=e.target.closest('[data-node],[data-action]');if(!el)return
 const {node,action:a}=el.dataset
 if(a?.startsWith('analysis:'))return showAnalysis(a.slice(9))
 if(a?.startsWith('jump:'))return inspectCode(a.slice(5))
 if(a?.startsWith('stack:'))return openFile(files.indexOf(activeMap.stacks[+a.slice(6)].file))
 if(/^entry\d+$/.test(a)){modal.close();return loadFolder(root,false,entries[+a.slice(5)])}
 if(node)return select(node)
 if(/^file\d+$/.test(a))return openFile(+a.slice(4))
 if(a?.startsWith('view')){view=['Properties','Code','Relationships'][+a[4]];inspect();icons();return}
 actions[a]?.()
}
document.onkeydown=e=>{
 if(modal.open||document.body.classList.contains("designing"))return
 if(e.key==='Escape'){actions.home();if(document.body.classList.contains('wide'))wide(false)}
 if(e.target.matches('input,textarea,select'))return
 if(e.code==='Space'){spaceHeld=true;e.preventDefault()}
 if(e.key==='Enter'&&e.target.matches('g[data-node]'))select(e.target.dataset.node)
 if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y'?1:-1)}
}
document.onkeyup=e=>{if(e.code==='Space')spaceHeld=false}
window.onblur=()=>{spaceHeld=false;panning=null}
openFile(0)
