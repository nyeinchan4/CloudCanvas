import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'
import {png} from './export.js'
export async function composePDF(bytes,name,count,links){
 const doc=await PDFDocument.create()
 const image=await doc.embedPng(bytes)
 const font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold)
 const [w,h]=image.width>=image.height?[842,595]:[595,842]
 const page=doc.addPage([w,h]),ink=rgb(.08,.14,.22),muted=rgb(.29,.36,.46)
 doc.setTitle('CloudCanvas | '+name);doc.setCreator('CloudCanvas')
 page.drawRectangle({x:25,y:h-41,width:4,height:18,color:rgb(1,.49,0)})
 page.drawText('CloudCanvas',{x:37,y:h-38,size:16,font:bold,color:ink})
 page.drawText(name.replace(/[^ -~]/g,'_').slice(0,60),{x:166,y:h-37,size:11,font,color:muted})
 const scale=Math.min((w-50)/image.width,(h-110)/image.height)
 page.drawImage(image,{x:(w-image.width*scale)/2,y:45+(h-110-image.height*scale)/2,width:image.width*scale,height:image.height*scale})
 page.drawLine({start:{x:25,y:36},end:{x:w-25,y:36},color:rgb(.8,.84,.89),thickness:.6})
 page.drawText('AWS CloudFormation    /    '+count+' resources    /    '+links+' relationships',{x:25,y:19,size:9,font,color:muted})
 return doc.save()
}
export async function pdf(graph,name,count,links){
 const raster=await png(graph)
 return new Blob([await composePDF(await raster.arrayBuffer(),name,count,links)],{type:'application/pdf'})
}
