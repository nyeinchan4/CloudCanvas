import React,{useEffect,useRef,useState} from 'react'
import {convertToExcalidrawElements,CaptureUpdateAction} from '@excalidraw/excalidraw'

function append(editor,session,batch){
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

export function BoardAI({board,api,closeIcons,flush}){
 const key='cc-mcp:'+board.id
 const dialog=useRef()
 const [session,set]=useState(()=>JSON.parse(localStorage.getItem(key)||'null'))
 const [busy,wait]=useState(false),[message,say]=useState(''),[status,report]=useState('')
 function save(next){
  if(next)localStorage.setItem(key,JSON.stringify(next))
  else localStorage.removeItem(key)
  set(next)
 }
 const endpoint='/api/ai/'+session?.id
 const headers={Authorization:'Bearer '+session?.owner}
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
    const r=await fetch(endpoint+'?after='+session.after,{headers})
    if(stop)return
    if(r.status===410){save(null);say('Connection ended.');return}
    if(!r.ok)throw Error()
    const batches=await r.json()
    if(stop)return
    report('')
    if(batches.length&&api.current){
     for(const batch of batches)append(api.current,session,batch)
     await new Promise(resolve=>requestAnimationFrame(resolve))
     if(!stop&&await flush()&&!stop){
      save({...session,after:batches.at(-1).seq})
      return
     }
    }
   }catch{if(!stop)report('Unable to sync. Retrying…')}
   if(!stop)timer=setTimeout(receive,3000)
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
  save({...await r.json(),after:0,x:a.width/2/a.zoom.value-a.scrollX,y:a.height/2/a.zoom.value-a.scrollY})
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
 return <>
 <button className="ccOutline" onClick={()=>{closeIcons();say('');dialog.current.showModal()}}>{session?'● ':''}AI</button>
 <dialog ref={dialog} className="ccDialog" aria-label="AI connection" onKeyDown={e=>e.stopPropagation()}>
  <div className="ccRow"><b>AI connection</b><button aria-label="Close AI" onClick={()=>dialog.current.close()}>✕</button></div>
  <p style={{overflowWrap:'anywhere'}}>{board.name} · Streamable HTTP MCP</p>
  {session?<>
   <p>Expires {new Date(session.expires).toLocaleString()} · {session.after} batches received</p>
   <input readOnly aria-label="MCP URL" value={url} onFocus={e=>e.target.select()}/>
   <button disabled={busy} onClick={copy(url)}>Copy URL</button>
   <button disabled={busy} onClick={copy(session.token)}>Copy token</button>
   <p>Use the token as a Bearer credential. The configuration includes it. Keep both private.</p>
   <button disabled={busy} className="ccPrimary" onClick={copy(JSON.stringify(config,null,2))}>Copy MCP config</button>
   <button disabled={busy} onClick={()=>run(revoke)}>Revoke</button>
   <p role="status">{status}</p>
  </>:<>
   <p>Allow an MCP client to add editable shapes, text and connectors to this board for 24 hours. Existing content stays private.</p>
   <p>Anyone with the token can send drawings and read this session’s submissions. Open this board in one tab before expiry to receive them. Revoke to discard pending drawings.</p>
   <button className="ccPrimary" disabled={busy} onClick={()=>run(start)}>Connect for 24 hours</button>
  </>}
  <div role="status">{message}</div>
 </dialog></>
}
