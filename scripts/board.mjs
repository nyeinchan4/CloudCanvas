import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const dir=path.dirname(require.resolve('@excalidraw/excalidraw'))
const fonts=['Inter','Roboto','Open Sans']
fs.copyFileSync(dir+"/index.css","dist/client/editor.css")
fs.cpSync(dir+'/fonts','dist/client/fonts',{recursive:true})
for(const font of fonts){
 const slug=font.toLowerCase().replace(' ','-')
 const base=path.dirname(require.resolve('@fontsource/'+slug+'/package.json'))
 fs.copyFileSync(base+'/files/'+slug+'-latin-400-normal.woff2','dist/client/fonts/'+slug+'.woff2')
 fs.copyFileSync(base+'/LICENSE','dist/client/fonts/'+slug+'-license.txt')
}
await build({
 entryPoints:['board.jsx'],outfile:'dist/client/board.js',bundle:true,minify:true,format:'esm',conditions:['production'],
 define:{'process.env.NODE_ENV':'"production"','import.meta.env.DEV':'false','import.meta.env.PROD':'true'},
 plugins:[{name:'professional-fonts',setup(build){
  // Add font IDs without replacing any native Excalidraw families. Pin the upstream bundle.
  let patched=false
  build.onLoad({filter:/@excalidraw\/excalidraw\/dist\/prod\/.*\.js$/},({path})=>{
   let contents=fs.readFileSync(path,'utf8')
   if(!contents.includes('Excalifont:5,Nunito:6'))return
   const marker='n("Nunito",...xc)'
   if(!contents.includes(marker))throw Error('Check font registration against Excalidraw version')
   contents=contents.replace('Excalifont:5,Nunito:6','Excalifont:5,Nunito:6,Inter:21,Roboto:22,"Open Sans":23')
    .replace('[Ie.Nunito]:{metrics:',fonts.map((_,i)=>'['+(21+i)+']:{metrics:{unitsPerEm:1000,ascender:960,descender:-250,lineHeight:1.25},icon:la},').join('')+'[Ie.Nunito]:{metrics:')
    .replace(marker,marker+fonts.map(f=>',n("'+f+'",{uri:"./fonts/'+f.toLowerCase().replace(' ','-')+'.woff2"})').join(''))
   patched=true
   return {contents,loader:'js'}
  })
  build.onEnd(()=>{if(!patched)throw Error('Custom font registration failed')})
 }}]
})
