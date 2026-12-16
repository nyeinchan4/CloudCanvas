import {png,drawio} from './export.js'
import {pdf} from './pdf.js'
import {architecture,renderArchitecture} from './architecture.js'
import {combine} from './combined.js'
import {layout,renderGraph,xml} from './network.js'

export function combinedView(map,dark,openSource,back){
 const {nodes,links,unmapped}=combine(map)
 const dialog=document.createElement('dialog')
 dialog.className='merged'
 let offsets={},summary=architecture(nodes,offsets)
 const initial=summary.cards[0].n.id
 let selected=initial,mode='architecture',filter=links.length?'cross':'selected',zoom=1,plan
 const issues=map.issues.length+unmapped.length
 const label=n=>xml(n.stackNumber+' · '+n.logicalId)
 const resourceBtn=n=>'<button data-pick="'+n.id+'">'+label(n)+'</button>'
 dialog.innerHTML=`<div class="mergeTop"><button data-cmd="back">‹ Stacks</button><b>Combined architecture</b><small>${map.stacks.length} files · ${nodes.size} resources · ${links.length} cross-stack link${links.length===1?'':'s'}</small><button data-cmd="close" aria-label="Close combined view">✕</button></div>
 <div class="mergeTools"><button data-cmd="architecture">Architecture</button><button data-cmd="overview">By file</button><button data-cmd="network">Network</button><button data-cmd="dependencies">Dependencies</button>
 <select aria-label="Connection visibility"><option value="cross">Cross-stack links</option><option value="selected">Selected links</option><option value="all">All links</option></select>
 <button data-cmd="minus" aria-label="Zoom out">−</button><button data-cmd="fit">Fit</button><button data-cmd="plus" aria-label="Zoom in">+</button><button data-cmd="reset">Reset</button><select aria-label="Export format"><option>SVG</option><option>PNG</option><option>PDF</option><option value="drawio">Draw.io</option></select><button class="primary" data-cmd="export">Export</button><small role="alert"></small></div>
 <div class="mergeBody"><div class="mergeScroll"><div></div></div><div class="mergeInfo">
 ${map.stacks.map(s=>'<div class="mergeFile">'+xml((s.i+1)+' · '+(s.file.path||s.file.name))+'</div>').join('')}
 ${issues?'<button data-cmd="back">'+issues+' issues · Review stacks</button>':''}
 <input type="search" placeholder="Find resource or file…" aria-label="Find resource or file"><div class="mergeMatches"></div><div class="mergeDetail"></div>
 <details><summary>Cross-stack links (${links.length})</summary>${links.map(l=>'<div>'+resourceBtn(nodes.get(l.from))+' → '+resourceBtn(nodes.get(l.to))+'<small>'+xml(l.label)+'</small></div>').join('')}</details></div></div>`
 document.body.append(dialog)
 const q=s=>dialog.querySelector(s),scroller=q('.mergeScroll'),surface=scroller.firstElementChild
 q('select').value=filter
 function graphForView(){
  return mode==='architecture'?renderArchitecture(summary,selected,dark):renderGraph(plan,filter==='cross'?null:selected,dark,filter!=='all')
 }
 function draw(){
  q('select').hidden=mode==='architecture'
  q('[data-cmd=reset]').hidden=mode!=='architecture'
  if(mode==='architecture'){
   plan=summary
   if(!summary.visible.has(selected))selected=initial
  }
  if(!plan)plan=layout(nodes,mode)
  plan.combined=true
  plan.crossOnly=filter==='cross'
  const graph=graphForView()
  surface.innerHTML=graph.svg
  const n=nodes.get(selected)
  const related=[...new Set([...n.deps,...n.refs])]
  q('.mergeDetail').innerHTML='<h3>'+label(n)+'</h3><small>'+xml(n.type)+'</small><button data-cmd="source" class="primary">Open source file</button><small>'+xml(n.source)+'</small><pre>'+xml(n.code)+'</pre><details><summary>Related resources ('+related.length+')</summary>'+related.map(id=>resourceBtn(nodes.get(id))).join('')+'</details>'
  for(const b of dialog.querySelectorAll('[data-cmd]'))b.classList.toggle('on',b.dataset.cmd===mode)
  size()
 }
 function size(){
  if(!plan)return
  const scale=Math.min(scroller.clientWidth/plan.w,scroller.clientHeight/plan.h)*zoom
  const svg=surface.firstElementChild
  svg.style.width=plan.w*scale+'px'
  svg.style.height=plan.h*scale+'px'
  q('[data-cmd="fit"]').textContent=zoom===1?'Fit':Math.round(zoom*100)+'%'
 }
 function pick(id){
  if(mode==='architecture'&&!summary.visible.has(id)){mode='overview';plan=null;zoom=1}
  selected=id
  if(mode!=='architecture')filter=q('select').value='selected'
  q('input').value='';q('.mergeMatches').innerHTML=''
  draw()
  if(zoom>1)surface.querySelector('[data-node="'+id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 q('input').oninput=e=>{
  const term=e.target.value.trim().toLowerCase()
  const matches=[...nodes.values()].filter(n=>(n.source+' '+n.logicalId+' '+n.type).toLowerCase().includes(term))
  q('.mergeMatches').innerHTML=term?matches.map(resourceBtn).join('')||'No matches':''
 }
 q('select').onchange=e=>{filter=e.target.value;draw()}
 let move
 surface.onpointerdown=e=>{
  const key=e.target.closest('[data-move]')?.dataset.move
  if(mode!=='architecture'||!key||e.button!==0)return
  const b=summary.visible.get(key)
  move={b,x:e.clientX,y:e.clientY,scale:surface.firstElementChild.getBoundingClientRect().width/summary.w,old:offsets[key],pointer:e.pointerId}
 }
 surface.onpointermove=e=>{
  if(!move||move.pointer!==e.pointerId)return
  const {b,scale}=move,dx=e.clientX-move.x,dy=e.clientY-move.y
  if(!move.active&&Math.hypot(dx,dy)<4)return
  if(!move.active){surface.setPointerCapture(e.pointerId);move.active=true}
  offsets[b.key]=[b.dx-(b.parent?.dx||0)+dx/scale,b.dy-(b.parent?.dy||0)+dy/scale]
  summary=architecture(nodes,offsets,b.key)
  plan=summary;plan.combined=true
  surface.innerHTML=graphForView().svg;size()
 }
 function finishMove(e){
  if(!move)return
  if(move.active){
   if(e.type==='pointercancel')offsets[move.b.key]=move.old
   selected=move.b.key
   summary=architecture(nodes,offsets);draw()
  }
  move=null
 }
 surface.onpointerup=surface.onpointercancel=surface.onlostpointercapture=finishMove
 surface.onpointerleave=()=>{if(!move?.active)move=null}
 async function download(){
  const kind=q('[aria-label="Export format"]').value.toLowerCase(),a=document.createElement('a')
  const status=q('[role=alert]')
  status.textContent=''
  try{
   const graph=graphForView()
   let data
   if(kind==='drawio'){
    const exported=mode!=='architecture'&&filter==='cross'?{...plan,edges:plan.edges.filter(e=>e.from.n.source!==e.to.n.source)}:plan
    data=new Blob([await drawio(exported,dark,mode!=='architecture'&&filter==='selected',selected)],{type:'application/xml'})
   }else if(kind==='pdf')data=await pdf(graph,'Combined '+mode,nodes.size,plan.edges.length)
   else if(kind==='png')data=await png(graph)
   else data=new Blob([graph.svg],{type:'image/svg+xml'})
   a.href=URL.createObjectURL(data);a.download='combined-'+mode+'.'+kind;a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  }catch(error){status.textContent='Export failed · '+error.message}
 }
 dialog.onclick=e=>{
  e.stopPropagation()
  const el=e.target.closest('[data-cmd],[data-node],[data-pick]')
  if(!el)return
  const {cmd,node,pick:id}=el.dataset
  if(node||id)return pick(node||id)
  if(['architecture','overview','network','dependencies'].includes(cmd)){mode=cmd;plan=null;zoom=1;draw()}
  if(['fit','plus','minus'].includes(cmd)){
   zoom=cmd==='fit'?1:Math.min(8,Math.max(0.5,zoom*(cmd==='plus'?1.25:0.8)));size()
  }
  if(cmd==='export')return download()
  if(cmd==='reset'){offsets={};summary=architecture(nodes);zoom=1;draw()}
  if(['back','source','close'].includes(cmd))dialog.close()
  if(cmd==='source')openSource(nodes.get(selected))
  if(cmd==='back')back()
 }
 dialog.onkeydown=e=>{
  e.stopPropagation()
  if(e.key==='Enter'&&e.target.dataset.node)pick(e.target.dataset.node)
 }
 const observer=new ResizeObserver(size)
 dialog.onclose=()=>{observer.disconnect();dialog.remove()}
 dialog.showModal();draw();observer.observe(scroller)
}
