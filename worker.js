import {routeAI} from "./mcp.js"
export {BoardQueue} from "./mcp.js"
import app from './dist/server/index.js'
const pages=[
 ['/privacy','/privacy.html'],
 ['/whiteboard','/whiteboard.html'],
 ['/cloudformation-visualizer','/visualizer.html']
]
export default {
 async fetch(request,env){
  const url=new URL(request.url)
  if(url.pathname.startsWith("/api/ai")||url.pathname.startsWith("/mcp/"))return routeAI(request,env,url)
  if(url.pathname.startsWith('/api/rooms/')){
   if(request.method==='PUT' && request.headers.get('X-Version')==='new'){
    const key=request.headers.get('CF-Connecting-IP')||'local'
    if(!(await env.ROOM_CREATION.limit({key})).success)
     return new Response('Please retry in a minute.',{status:429,headers:{'Retry-After':'60'}})
   }
   return app.fetch(request,env)
  }
  for(const [route,file] of pages){
   if(url.pathname===file||url.pathname===route+'/'){
    // Preserve queries and let browsers inherit the original #live fragment.
    url.pathname=route
    return Response.redirect(url.href,308)
   }
   if(url.pathname===route){
    url.pathname=file
    break
   }
  }
  if(url.pathname==='/')url.pathname='/index.html'
  const asset=new Request(url,request)
  asset.headers.delete('Authorization')
  asset.headers.delete('Cookie')
  const original=await env.ASSETS.fetch(asset)
  const result=new Response(original.body,original)
  result.headers.set('Cache-Control','no-cache')
  result.headers.set('X-Content-Type-Options','nosniff')
  result.headers.set('Referrer-Policy','no-referrer')
  result.headers.set('X-Frame-Options','DENY')
  return result
 }
}
