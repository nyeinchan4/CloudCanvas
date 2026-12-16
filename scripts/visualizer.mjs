import {build} from 'esbuild'
import {createRequire} from 'node:module'

// All three PDF packages support pako 1.0.11. Resolve from pdf-lib so they
// share one copy while the separate whiteboard build keeps Excalidraw's v2.
const require=createRequire(import.meta.url)
const pdfRequire=createRequire(require.resolve('pdf-lib'))
await build({
 entryPoints:['app.js'], bundle:true, minify:true,
 alias:{pako:pdfRequire.resolve('pako')},
 outfile:'dist/client/app.js'
})
