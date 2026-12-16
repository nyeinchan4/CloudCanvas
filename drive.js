const scope='https://www.googleapis.com/auth/drive.file'
const root='https://www.googleapis.com/drive/v3/files'
const marker='cloudcanvasBackup'
export const validID=id=>/^\d+[\w-]*\.apps\.googleusercontent\.com$/.test(id)
export const defaultClientID='323684617375-iujovlrpc2ld2c4alou3kjqrt7eomnb4.apps.googleusercontent.com'
export function driveClient(saved){
 return saved&&validID(saved)?saved:defaultClientID
}
export function loadGoogle(){
 if(window.google?.accounts?.oauth2)return Promise.resolve()
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='https://accounts.google.com/gsi/client'
  const timeout=setTimeout(()=>script.onerror(),15000)
  script.onload=()=>{
   clearTimeout(timeout)
   if(window.google?.accounts?.oauth2)resolve()
   else reject(Error('Google sign-in is unavailable.'))
  }
  script.onerror=()=>{clearTimeout(timeout);script.remove();reject(Error('Could not load Google sign-in. Try the synced folder option.'))}
  document.head.append(script)
 })
}
export function authorize(id){
 return new Promise((resolve,reject)=>{
  if(!validID(id))throw Error('Enter a Google Web client ID.')
  const client=window.google.accounts.oauth2.initTokenClient({
   client_id:id,scope,include_granted_scopes:false,
   callback:r=>r.access_token?resolve(r.access_token):reject(Error('Google Drive permission was not granted.')),
   error_callback:()=>reject(Error('Google sign-in was closed or blocked. Please retry.'))
  })
  client.requestAccessToken({prompt:'select_account'})
 })
}
async function request(token,url,init={}){
 const r=await fetch(url,{...init,headers:{Authorization:'Bearer '+token,...init.headers}})
 if(!r.ok){
  const detail=await r.json().catch(()=>null)
  throw Error(detail?.error?.message||'Google Drive request failed ('+r.status+').')
 }
 return r
}
async function list(token,kind){
 const query=new URLSearchParams({q:"trashed=false and 'me' in owners and appProperties has { key='"+marker+"' and value='"+kind+"' }",fields:'files(id,name,createdTime,size,ownedByMe,shared)',orderBy:'createdTime desc',pageSize:'50'})
 const {files}=await (await request(token,root+'?'+query)).json()
 return files.filter(file=>file.ownedByMe===true&&file.shared===false)
}
export const backups=token=>list(token,'archive')
export async function download(token,id){
 return (await request(token,root+'/'+encodeURIComponent(id)+'?alt=media')).blob()
}
export async function upload(token,{name,body}){
 let [folder]=await list(token,'folder')
 if(!folder){
  const metadata={name:'CloudCanvas Backups',mimeType:'application/vnd.google-apps.folder',appProperties:{[marker]:'folder'}}
  folder=await (await request(token,root+'?fields=id,shared,ownedByMe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(metadata)})).json()
 }
 if(!folder.id||folder.shared!==false||folder.ownedByMe!==true)throw Error('Choose a private Drive destination.')
 const metadata={name,parents:[folder.id],appProperties:{[marker]:'archive'}}
 const start=await request(token,'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size',{
  method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(body.size)},body:JSON.stringify(metadata)
 })
 const location=start.headers.get('Location')
 if(!location||new URL(location).origin!=='https://www.googleapis.com')throw Error('Could not start a Google Drive upload.')
 const saved=await (await request(token,location,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body})).json()
 if(!saved.id||Number(saved.size)!==body.size)throw Error('Drive did not confirm the full upload. Check the folder before retrying.')
 return 'https://drive.google.com/drive/folders/'+encodeURIComponent(folder.id)
}
