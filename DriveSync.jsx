import React,{useRef,useState} from 'react'
import {boardKeys} from './collections.js'
import {readBackup,restoredCatalog} from './backup.js'
import {driveClient,loadGoogle,authorize,upload,backups,download} from './drive.js'


export function DriveSync({catalog,backup,change}){
 const dialog=useRef(),input=useRef(),token=useRef()
 const [id]=useState(()=>driveClient(null)),[ready,setReady]=useState(false)
 const [busy,setBusy]=useState(''),[message,tell]=useState(''),[error,warn]=useState('')
 const [files,list]=useState(null),[copy,choose]=useState(null),[link,folder]=useState('')
 const clear=()=>{warn('');tell('');folder('')}
 function run(label,fn){
  if(busy)return
  clear();setBusy(label)
  Promise.resolve().then(fn).catch(e=>{if(e.name!=='AbortError')warn(e.message||'Backup failed. Please retry.')}).finally(()=>setBusy(''))
 }
 function connect(){
  run('Connecting to Google…',async()=>{
   await loadGoogle()
   setReady(true)
  })
 }
 function open(){
  clear();list(null);choose(null);dialog.current.showModal()
  if(!ready)connect()
 }
 function drive(restore){
  run('Waiting for Google…',async()=>{
   const access=await authorize(id)
   if(restore){
    setBusy('Finding backups…')
    const found=await backups(access)
    if(found.length)token.current=access
    list(found)
   }else{
    setBusy('Preparing all boards…')
    const data=await backup()
    setBusy('Uploading to Drive…')
    folder(await upload(access,data))
    tell('Backup saved to CloudCanvas Backups.')
    token.current=null
   }
  })
 }
 function local(useFolder){
  run('Preparing backup…',async()=>{
   const dir=useFolder?await window.showDirectoryPicker({mode:'readwrite'}):null
   const {name,body}=await backup()
   if(dir){
    const file=await dir.getFileHandle(name,{create:true})
    const writer=await file.createWritable()
    await writer.write(body);await writer.close()
    tell('Saved to '+dir.name+'. Check your Drive app for upload status.')
   }else{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(body);a.download=name;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    tell('Download requested. Upload the file to Google Drive to keep a cloud copy.')
   }
  })
 }
 function restore(){
  run('Restoring collections…',async()=>{
   const {next,copies}=restoredCatalog(catalog,copy)
   await change(next,copies)
   choose(null);list(null);token.current=null
   tell('Restored '+copies.length+' boards. Open Collections to view them.')
  })
 }
 return <>
 <button className="ccOutline ccDrive" onClick={open}><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"><path fill="#249b60" d="M8 2h8L6 20H2l-2-4z"/><path fill="#ffb51a" d="M8 2h8l8 14h-8z"/><path fill="#4285f4" d="M8 13h14l2 3-3 5H4z"/></svg>Sync Drive</button>
 <dialog ref={dialog} className="ccDialog ccBackup" aria-label="Sync Drive" onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{token.current=null;choose(null);list(null)}} onKeyDown={e=>e.stopPropagation()}>
 <div className="ccRow"><b>Sync Drive</b><button disabled={!!busy} aria-label="Close backup" onClick={()=>dialog.current.close()}>✕</button></div>
 <fieldset disabled={!!busy}>
 {copy?<><h3>Restore as new collections?</h3>
 <p>{copy.catalog.folders.length} collections · {boardKeys(copy.catalog).length} boards</p>
 <p>Your existing drawings will stay in place. Only restore files you trust.</p>
 <button onClick={()=>choose(null)}>Cancel</button><button className="ccPrimary" onClick={restore}>Restore copies</button></>:files?<><p>{files.length?'Choose a recent backup to restore.':'No CloudCanvas backups found in this account.'}</p>
 <div className="ccPages">{files.map(f=><button key={f.id} onClick={()=>run('Reading backup…',async()=>choose(await readBackup(await download(token.current,f.id))))}>{f.name}</button>)}</div>
 <button onClick={()=>{list(null);token.current=null}}>Back</button></>:<>
 <div className="ccBackupCount">{catalog.folders.length} collections · {boardKeys(catalog).length} boards</div>
 <p>Boards are saved in this browser profile. On shared computers, use a separate profile. Back up all local boards to the Google account you choose. Drive backups are unencrypted.</p>
 {ready&&<><button className="ccPrimary" onClick={()=>drive(false)}>Back up to Google Drive</button>
 <button onClick={()=>drive(true)}>Restore from Drive</button></>}
 {!ready&&!busy&&<button onClick={connect}>Retry Google connection</button>}
 <hr/>
 {window.showDirectoryPicker&&<button onClick={()=>local(true)}>Save to a synced Drive folder</button>}
 <button onClick={()=>local(false)}>Download backup</button><button onClick={()=>input.current.click()}>Restore file</button>
 <input ref={input} hidden type="file" accept=".gz,.cloudcanvas.gz" onChange={e=>{
  const file=e.target.files[0];e.target.value=''
  if(file)run('Checking backup…',async()=>choose(await readBackup(file)))
 }}/>
 </>}
 </fieldset>
 {(busy||message)&&<p role="status">{busy||message}</p>}{error&&<p role="alert">{error}</p>}
 {link&&<a target="_blank" rel="noreferrer" href={link}>Open backup folder ↗</a>}
 </dialog></>
}
