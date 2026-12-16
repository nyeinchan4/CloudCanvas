import {catalog,popular,fields,valueOf,yaml,createDesign,generate,addResource,suggestedID,connect,disconnect,removeResource,move,designGraph,compare} from './designer.js'
import {icon} from './aws.js'
import {xml} from './network.js'
import {pdf} from './pdf.js'
import {analyze} from './intelligence.js'
import {parse} from './model.js'

const $=s=>document.querySelector(s)
const button=(act,name,cls='',disabled=false)=>'<button class="'+cls+'" data-do="'+xml(act)+'" '+(disabled?'disabled':'')+'>'+xml(name)+'</button>'
const option=(val,name,selected=false)=>'<option value="'+xml(val)+'" '+(selected?'selected':'')+'>'+xml(name)+'</option>'
const quantity=(n,s)=>n+' '+s+(n===1?'':'s')
const json=v=>v===undefined?'—':JSON.stringify(v,null,2)
const save=(blob,name)=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
export function studio(api){
 const dialog=$('dialog'),el=document.createElement('div')
 el.id='studio';el.hidden=true;document.body.append(el)
 let d,name,id,graph,zoom,drag,wire,past=[],future=[],formType,point,errorTimer,source
 const dark=()=>document.body.classList.contains('dark')
 function alertUser(msg){
  if(dialog.open){let note=$('#studioError');if(!note){note=document.createElement('p');note.id='studioError';$('#content').append(note)}note.textContent=msg}
  else{clearTimeout(errorTimer);$('#studioAlert').textContent=msg;errorTimer=setTimeout(()=>$('#studioAlert').textContent='',5000)}
 }
 function pop(title,html){
  api.popup(title,html);dialog.classList.add('studioDialog')
 }
 dialog.addEventListener('close',()=>{if(!dialog.open)dialog.classList.remove('studioDialog')})
 function start(src,file){
  const draft=createDesign(src)
  source=src;d=draft;name=file.replace(/(-design)?\.(json|ya?ml)$/i,'')+'-design.yaml';past=[];future=[];id=Object.keys(d.doc.Resources)[0];wire=null;zoom=1
  dialog.close();el.hidden=false;document.body.classList.add('designing')
  el.innerHTML='<div class="studioHead">'+button('exit','← Visualizer')+'<strong>Architecture designer</strong><span></span>'+button('start','New / Open','border')+button('compare','Compare','border')+button('pdf','Export PDF','border')+button('yaml','Generate YAML','primary')+'</div><div class="studioBody"><aside class="palette"><h3>Resource library</h3><label><input id="findType" placeholder="Search AWS services…" aria-label="Search AWS resources"></label><small id="matchCount"></small><div id="library"></div></aside><section><div id="studioBar"></div><div id="board"></div><div id="studioStatus"></div></section><aside id="properties"></aside></div><div role="alert" id="studioAlert"></div>'
  $('#findType').oninput=library;library()
  const board=$('#board')
  board.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='copy'}
  board.ondrop=e=>{
   e.preventDefault()
   const type=e.dataTransfer.getData('text/plain')
   if(catalog.includes(type)){const [x,y]=coords(e);newResource(type,[x-92,y-28])}
  }
  board.onpointerdown=e=>{
   const item=e.target.closest('[data-move],[data-note]')
   if(!item||e.button!==0)return
   const key=item.dataset.move??'@'+item.dataset.note
   const note=d.notes[+key.slice(1)],pos=key.startsWith('@')?[note.x,note.y]:d.coords[key]
   drag={key,pos,origin:coords(e),old:structuredClone(d)}
   board.setPointerCapture(e.pointerId)
  }
  board.onpointermove=e=>{
   if(!drag||wire)return
   const p=coords(e),dx=p[0]-drag.origin[0],dy=p[1]-drag.origin[1]
   if(!drag.moved&&Math.hypot(dx,dy)<5)return
   drag.moved=true
   const x=Math.max(8,Math.round(drag.pos[0]+dx)),y=Math.max(45,Math.round(drag.pos[1]+dy))
   if(drag.key.startsWith('@'))Object.assign(d.notes[+drag.key.slice(1)],{x,y})
   else d.coords[drag.key]=[x,y]
   draw(true)
  }
  board.onpointercancel=()=>{if(drag){d=drag.old;drag=null;refresh()}}
  board.onpointerup=()=>{
   if(!drag)return
   const {key,old,moved}=drag;drag=null
   if(wire&&!key.startsWith('@')){linkDialog(key);return}
   if(moved){
    if(!key.startsWith('@'))move(d,key,...d.coords[key])
    push(old)
   }
   id=key;refresh()
  }
  refresh()
 }
 function coords(e){
  const r=$('#board svg').getBoundingClientRect()
  return [(e.clientX-r.left)*graph.w/r.width,(e.clientY-r.top)*graph.h/r.height]
 }
 function library(){
  const q=$('#findType').value.trim().toLowerCase()
  const matches=q?catalog.filter(t=>t.toLowerCase().includes(q)):popular
  $('#matchCount').textContent=q?matches.length+' matches · refine search':'Popular · Search all '+catalog.length+' types'
  $('#library').innerHTML=matches.slice(0,100).map(type=>'<button draggable="true" data-do="add:'+type+'" title="'+type+'">'+icon(type,29)+'<span><b>'+type.split('::')[2]+'</b><small>'+type.split('::')[1]+'</small></span></button>').join('')||'<p>No matching resources</p>'
 }
 el.ondragstart=e=>{
  const target=e.target.closest('#library button')
  if(!target)return e.preventDefault()
  e.dataTransfer.setData('text/plain',target.dataset.do.slice(4));e.dataTransfer.effectAllowed='copy'
 }
 function push(old){past.push(old);if(past.length>40)past.shift();future=[]}
 function update(fn,next=id){
  const copy=structuredClone(d)
  fn(copy)
  if(Object.keys(copy.doc.Resources).length)generate(copy,false)
  push(d);d=copy;id=next;wire=null;dialog.close();refresh()
 }
 function draw(moving=false){
  const board=$('#board')
  graph=designGraph(d,id,dark(),moving)
  board.innerHTML=graph.svg
  const svg=board.firstChild
  const scale=drag?.scale||Math.min(board.clientWidth/graph.w,board.clientHeight/graph.h)*zoom
  if(drag)drag.scale=scale
  svg.style.width=graph.w*scale+'px';svg.style.height=graph.h*scale+'px'
  if(!graph.nodes.size&&!d.notes.length)board.insertAdjacentHTML('beforeend','<div class="blank"><strong>Build your architecture</strong><p>Drag an AWS resource here or select one from the library.</p></div>')
 }
 new ResizeObserver(()=>{if(!el.hidden&&d)draw()}).observe(el)
 function refresh(){
  draw()
  const n=graph.nodes.get(id),note=id?.startsWith('@')?d.notes[+id.slice(1)]:null
  const count=graph.nodes.size
  $('#studioBar').innerHTML=button('undo','Undo','',!past.length)+button('redo','Redo','',!future.length)+button('connect',wire?'Cancel link':'Connect',wire?'active':'border',!n||count<2)+button('note','+ Note','border')+'<span></span>'+button('minus','−')+button('fit',Math.round(zoom*100)+'%')+button('plus','+')
  $('#studioStatus').textContent=wire?'Select the resource that '+wire+' depends on.':quantity(count,'resource')+' · '+quantity(graph.plan.edges.length,'connection')+' · '+quantity(count?analyze(graph.nodes).findings.length:0,'finding')+' · Browser copy'
  let body='<h3>Design properties</h3>'
  if(n){
   body+='<div class="identity">'+icon(n.type,32)+'<span><b>'+id+'</b><small>'+n.type+'</small></span></div>'+button('properties','Edit properties & label','primary')+'<div class="studioDetail">'
   const r=d.doc.Resources[id]
   if(d.labels[id])body+='<b>'+xml(d.labels[id])+'</b>'
   body+='<h4>Connections</h4>'
   for(const key of n.deps){
    const explicit=[r.DependsOn||[]].flat().includes(key)
    body+='<div class="dep">'+button('select:'+key,key,'link')+(explicit?button('unlink:'+key,'Unlink','border'):'<small>Property reference</small>')+'</div>'
   }
   if(!n.deps.size)body+='<p>Select Connect, then choose a target on the canvas.</p>'
   body+='<h4>CloudFormation YAML</h4><pre>'+xml(yaml({[id]:r}))+'</pre>'+button('delete','Remove resource','danger')+'</div>'
  }else if(note)body+='<div class="studioDetail"><p>'+xml(note.text)+'</p>'+button('editNote','Edit note','border')+button('delete','Remove note','danger')+'</div>'
  else body+='<div class="studioDetail"><p>Select a resource to configure its properties and connections.</p></div>'
  $('#properties').innerHTML=body
 }
 function newResource(type,at){
  formType=type;point=at;wire=null
  const proposed=suggestedID(d,type)
  propDialog(proposed,type,true)
 }
 function propDialog(key,type,adding){
  const obj=adding?{}:d.doc.Resources[key].Properties||{}
  const rules=fields(type),existing=Object.keys(obj)
  const shown=[...new Set([...existing,...Object.keys(rules).filter(k=>rules[k].startsWith('!'))])]
  pop(adding?'Add resource':'Edit resource','<div class="typeTitle">'+icon(type,30)+xml(type)+'</div><div class="fieldLine"><label>Logical ID<input id="logical" value="'+xml(key)+'" '+(adding?'':'readonly')+'></label><label>Diagram label<input id="caption" maxlength="64" value="'+xml(adding?'':d.labels[key]||'')+'" placeholder="Optional"></label></div><div id="fields"></div><div class="fieldLine"><select id="more" aria-label="Add a property"><option value="">+ Add property</option>'+Object.keys(rules).sort().map(k=>option(k,k)).join('')+'</select><input id="customKey" placeholder="Custom property">'+button('custom','Add','border')+'</div><p class="note">Values accept YAML, including lists, mappings and !Ref. Leave a field blank to omit it. Required properties are marked *.</p>'+button(adding?'create':'applyProp',adding?'Add to canvas':'Apply changes','primary'))
  const insert=(k,val)=>{
   if(!k||[...$('#fields').children].some(row=>row.dataset.key===k))return
   const row=document.createElement('div');row.className='field';row.dataset.key=k
   const raw=val===undefined?'':yaml(val).trimEnd()
   row.innerHTML='<label>'+xml(k)+(rules[k]?.startsWith('!')?' *':'')+'<textarea spellcheck="false" rows="'+Math.min(10,Math.max(1,raw.split('\n').length))+'" placeholder="YAML value">'+xml(raw)+'</textarea></label>'+button('dropField','×')
   $('#fields').append(row)
  }
  shown.forEach(k=>insert(k,obj[k]))
  $('#more').onchange=e=>{insert(e.target.value);e.target.value=''}
  $('#customKey').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('#content [data-do=custom]').click()}}
  $('#content [data-do=custom]').onclick=()=>{
   const k=$('#customKey').value.trim()
   if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(k))return alertUser('Enter a property name.')
   insert(k);$('#customKey').value=''
  }
 }
 function applyProps(adding){
  const key=$('#logical').value.trim(),label=$('#caption').value.trim()
  const props=Object.fromEntries([...$('#fields').children].flatMap(row=>{
   const text=row.querySelector('textarea').value
   return text.trim()?[[row.dataset.key,valueOf(text)]]:[]
  }))
  update(copy=>{
   if(adding)addResource(copy,key,formType,props,point)
   else if(Object.keys(props).length)copy.doc.Resources[key].Properties=props
   else delete copy.doc.Resources[key].Properties
   if(label)copy.labels[key]=label
   else delete copy.labels[key]
  },key)
 }
 function linkDialog(to){
  if(to===wire)return alertUser('Choose a different target.')
  const from=wire;wire=null;refresh()
  const rules=fields(d.doc.Resources[from].Type)
  const choices=Object.keys(rules).filter(k=>/^(\[)?(string|any)$/.test(rules[k].replace(/^!/,'')))
  pop('Connect resources','<p>'+from+' → '+to+'</p><select id="linkKind" aria-label="Connection type">'+option('','DependsOn · creation order')+choices.map(k=>option(k,'Ref → '+k)).join('')+'</select><p>DependsOn controls creation order. Ref inserts the target’s return value into the selected property. Verify that the property accepts this value.</p>'+button('link','Connect','primary'))
  $('#content [data-do=link]').onclick=()=>attempt(()=>update(copy=>connect(copy,from,to,$('#linkKind').value)))
 }
 function editNote(edit){
  const i=edit?+id.slice(1):d.notes.length
  pop(edit?'Edit note':'Add a note','<textarea id="noteText" maxlength="160" placeholder="Add context to the diagram">'+xml(edit?d.notes[i].text:'')+'</textarea>'+button('noteSave','Save note','primary'))
  $('#content [data-do=noteSave]').onclick=()=>attempt(()=>{
   const text=$('#noteText').value.trim().replace(/\s+/g,' ')
   if(!text)throw Error('Enter note text.')
   update(copy=>{copy.notes[i]={...(copy.notes[i]||{x:22,y:Math.max(325,...graph.plan.items.map(b=>b.y+90),...d.notes.map(n=>n.y+135))}),text}},'@'+i)
  })
 }
 function generateDialog(){
  const src=generate(d)
  const findings=analyze(parse(src)).findings.length
  pop('Generate CloudFormation YAML','<label class="meta"><input type="checkbox" id="include" checked> Include diagram positions, labels and notes in Metadata</label><textarea id="yamlPreview" readonly spellcheck="false"></textarea><p>'+findings+' local findings. Review in the visualizer before deployment.</p><div class="fieldLine">'+button('openBuilt','Open in visualizer','border')+button('saveYaml','Download YAML','primary')+'</div>')
  $('#yamlPreview').value=src
  $('#include').onchange=()=>$('#yamlPreview').value=generate(d,$('#include').checked)
 }
 function startMenu(){
  pop('Architecture designer','<p>Create a browser copy or start with a blank canvas. Your original template stays unchanged.</p>'+button('from','Design from '+api.file().name,'primary')+button('blank','Start blank','border')+(d?button('resume','Resume current design','border')+'<p>Starting another design replaces the current draft. Download its YAML first to keep it.</p>':''))
 }
 function exit(){dialog.close();el.hidden=true;document.body.classList.remove('designing');api.resize()}
 function compareDialog(){
  const choices=api.files().map(f=>({name:f.path||f.name,src:f.src}))
  if(d&&Object.keys(d.doc.Resources).length)choices.push({name:'Designer draft',src:generate(d,false)})
  const right=el.hidden?api.files().indexOf(api.file()):choices.length-1
  const left=!el.hidden&&source?choices.findIndex(f=>f.src===source):right===0?1:0
  const picker=(key,title,idx)=>'<div><b>'+title+'</b><select id="'+key+'" aria-label="'+title+'">'+choices.map((f,i)=>option(i,(i+1)+' · '+f.name,i===idx)).join('')+'</select><input type="file" aria-label="Choose '+title+'" accept=".yaml,.yml,.json"></div>'
  pop('Compare templates','<div class="pickers">'+picker('base','Before',Math.max(0,left))+picker('next','After',right)+'</div><div id="differences"></div>')
  function diff(){
   const a=choices[$('#base').value],b=choices[$('#next').value]
   const result=compare(a.src,b.src)
   const rows=(fields)=>fields.map(f=>'<div class="pair"><b>'+xml(f.path||'Resource')+'</b><pre>'+xml(json(f.before))+'</pre><pre>'+xml(json(f.after))+'</pre></div>').join('')
   $('#differences').innerHTML='<div class="totals">'+['Added','Modified','Deleted'].map(kind=>'<strong class="'+kind+'">'+kind+' '+result.resources.filter(r=>r.status===kind).length+'</strong>').join('')+'</div>'+result.resources.map(r=>'<details class="difference '+r.status+'"><summary>'+icon(r.type,22)+xml(r.id)+' · '+r.status+'</summary>'+rows(r.fields)+'</details>').join('')+(result.sections.length?'<details class="difference"><summary>Other template changes · '+result.sections.length+'</summary>'+rows(result.sections)+'</details>':'')+(!result.resources.length&&!result.sections.length?'<p>No content changes detected.</p>':'')+'<p>Expand a change for before and after values. Diagram metadata and formatting are ignored.</p>'
  }
  for(const s of document.querySelectorAll('.pickers select')){
   s.onchange=()=>attempt(diff)
   s.nextElementSibling.onchange=async e=>{
    const f=e.target.files[0];if(!f)return
    try{
     if(f.size>1000000)throw Error('Choose a file up to 1 MB.')
     const src=await f.text();parse(src)
     s.add(new Option(f.name,choices.length));s.value=choices.length;choices.push({name:f.name,src});diff()
    }catch(err){alertUser(err.message)}
   }
  }
  diff()
 }
 function attempt(fn){try{$('#studioError')?.remove();fn()}catch(e){alertUser(e.message)}}
 const actions={
  start:startMenu,from:()=>start(api.file().src,api.file().name),blank:()=>start(null,'architecture'),resume:()=>{dialog.close();el.hidden=false;document.body.classList.add('designing');refresh()},exit,
  properties:()=>propDialog(id,d.doc.Resources[id].Type,false),create:()=>applyProps(true),applyProp:()=>applyProps(false),
  connect:()=>{wire=wire?null:id;refresh()},note:()=>editNote(false),editNote:()=>editNote(true),
  delete:()=>{pop('Remove from design?','<p>This affects only the draft. You can undo it.</p>'+button('confirmDelete','Remove','danger'))},
  confirmDelete:()=>{update(copy=>id.startsWith('@')?copy.notes.splice(+id.slice(1),1):removeResource(copy,id),null)},
  yaml:generateDialog,saveYaml:()=>save(new Blob([$('#yamlPreview').value],{type:'text/yaml'}),name),
  openBuilt:()=>{const src=$('#yamlPreview').value;exit();api.open(name,src)},
  pdf:async()=>{try{save(await pdf(graph,name,graph.nodes.size,graph.plan.edges.length),'cloudcanvas-design.pdf')}catch(e){alertUser(e.message)}},
  plus:()=>{zoom=Math.min(8,zoom*1.25);draw()},minus:()=>{zoom=Math.max(.4,zoom/1.25);draw()},fit:()=>{zoom=1;draw()},
  undo:()=>history(past,future),redo:()=>history(future,past),compare:compareDialog
 }
 function history(from,to){if(!from.length)return;to.push(d);d=from.pop();id=null;wire=null;refresh()}
 function handle(e){
  const target=e.target.closest('[data-do]');if(!target)return
  const action=target.dataset.do
  attempt(()=>{
   if(action==='dropField')target.closest('.field').remove()
   else if(action.startsWith('add:'))newResource(action.slice(4))
   else if(action.startsWith('unlink:'))update(copy=>disconnect(copy,id,action.slice(7)))
   else if(action.startsWith('select:')){id=action.slice(7);refresh()}
   else actions[action]?.()
  })
 }
 el.addEventListener('click',handle)
 dialog.addEventListener('click',handle)
 return {design:startMenu,compare:()=>attempt(compareDialog)}
}
