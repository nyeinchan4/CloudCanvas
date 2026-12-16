import {aws} from './aws.js'
import {Cloud,CloudCog,Network,LockKeyhole,ShieldCheck,Database,Cpu,Scaling,Waypoints,Cylinder as Bucket,Box,CodeXml,UsersRound,DoorOpen,Move,Container,Grid2x2} from 'lucide'
const purple='#8130ed',orange='#f58200',green='#389708',blue='#0873da',red='#ed3333'
function lines(shape){return shape.map(([t,a])=>'<'+t+' '+Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')}
export function diagram(nodes,selected,overview,dark){
 let ink=dark?'#edf3ff':'#192331',bg=dark?'#10141d':'#fff',accent=dark?'#62baff':'#0865c7'
 const rect=(x,y,w,h,c,fill='none',r=7,extra='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" stroke="${c}" fill="${fill}" ${extra}/>`
 const label=(x,y,t,s=11,b=600,a='middle',c=ink)=>`<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}" font-size="${s}" font-weight="${b}">${t}</text>`
 const service=new Map([[CloudCog,'EC2::VPC'],[DoorOpen,'EC2::InternetGateway'],[Waypoints,'ElasticLoadBalancingV2::LoadBalancer'],[Move,'AutoScaling::AutoScalingGroup'],[Cpu,'EC2::Instance'],[Database,'RDS::DBInstance'],[Bucket,'S3::Bucket'],[LockKeyhole,'EC2::Subnet']])
 const glyph=(x,y,i,c,s=36)=>service.has(i)?`<image x="${x}" y="${y}" width="${s}" height="${s}" href="${aws('AWS::'+service.get(i),c===green?'public':'private')}"/>`:`<g transform="translate(${x} ${y}) scale(${s/36})">${c?rect(0,0,36,36,'none',c,5)+rect(0,0,36,36,'none','url(#shine)',5):''}<g transform="translate(5 5) scale(1.08)" fill="none" stroke="${c?'white':ink}" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.55">${lines(i)}</g></g>`
 const group=(id,html)=>`<g data-node="${id}" role="button" tabindex="0" aria-label="${id}" ${selected===id?'class="picked"':''}><title>${id}</title>${html}</g>`
 const arrow=(path,c=ink)=>`<path d="${path}" stroke="${c}" stroke-width="1.55" fill="none" marker-end="url(#tip)" stroke-linejoin="round"/>`
 let w=700,h=624,out=''
 if(overview){
 out=rect(12,102,676,510,ink)+rect(12,102,46,38,'none','#222e40')+label(35,124,'aws',16,500,'middle','white')+'<path d="M22 128q13 7 26 0" stroke="#f90" fill="none"/>'+label(70,121,'AWS Cloud',12,700,'start')
 out+=glyph(330,0,UsersRound,null,40)+label(350,47,'Users',13)+arrow('M350 53V76')
 out+=group('InternetGateway',rect(328,79,44,44,purple,bg,22)+glyph(332,83,DoorOpen,purple)+label(350,137,'Internet Gateway',12)+label(350,150,'(IGW)'))
 out+=group('MyVPC',rect(30,158,640,402,purple)+glyph(30,158,CloudCog,purple,41)+label(78,175,'VPC (MyVPC)',12,700,'start')+label(78,190,'10.0.0.0/16',11,400,'start'))
 for(let j=0;j<2;j++){
  let x=j?405:102
  out+=rect(x,201,210,345,accent,'none',10,'stroke-dasharray="5 4"')+label(x+105,216,'Availability Zone '+(j?'B':'A'),11,600,'middle',accent)+label(x+105,229,'(ap-southeast-1'+(j?'b':'a')+')',10,500,'middle',accent)
  for(let k=0;k<2;k++){
   let y=k?438:241,c=k?blue:green,t=k?'Private':'Public'
   out+=group(t+'SubnetAZ'+(j+1),rect(x+17,y,176,51,'none',c+'25')+glyph(x+29,y+11,LockKeyhole,c,28)+label(x+68,y+22,t+' Subnet',11,700,'start')+label(x+68,y+37,'10.0.'+(k*10+j+1)+'.0/24',11,400,'start'))
  }
 }
 out+=arrow('M350 153V230')+arrow('M295 265H323')+arrow('M422 265H377')
 out+=group('ALB',glyph(326,233,Waypoints,purple,48)+label(350,295,'Application')+label(350,308,'Load Balancer',10)+label(350,321,'(ALB)'))
 out+=group('AppASG',rect(163,330,418,92,orange,orange+'17',9,'stroke-dasharray="5 4"')+glyph(273,333,Move,orange,21)+label(301,348,'Auto Scaling Group (AppASG)',11,700,'start',dark?'#ffaf42':'#a64900')+[176,426].map(x=>rect(x,359,143,55,'none',orange+'26')+glyph(x+10,367,Cpu,orange,39)+['EC2','(WebServer)','t3.medium'].map((t,i)=>label(x+57,375+i*14,t,11,i?450:700,'start')).join('')).join(''))
 out+=arrow('M325 279H313V303H229V357')+arrow('M375 279H387V303H479V357')+arrow('M229 414V429H336V473')+arrow('M479 414V429H364V473')
 for(let i=0;i<2;i++){
  let y=i?486:343,id=i?'DBSG':'WebServerSG'
  out+=group(id,rect(39,y,117,52,red,bg)+glyph(44,y+7,ShieldCheck,red,23)+label(72,y+17,id,10,700,'start')+label(72,y+32,i?'From WebSG':'Web access',10,400,'start')+label(72,y+44,i?'TCP 3306':'TCP 443',10,400,'start'))
 }
 out+=group('DBInstance',glyph(327,476,Database,purple,46)+label(350,536,'Amazon RDS')+label(350,550,'(MySQL)',11,400))
 out+=group('S3Bucket',glyph(289,569,Bucket,green,36)+label(336,584,'Amazon S3',12,700,'start')+label(336,599,'(S3Bucket)',11,400,'start'))
 }
 return {w,h,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial,sans-serif" style="background:${bg}"><rect width="100%" height="100%" fill="${bg}"/><defs><linearGradient id="shine" x2="1" y2="1"><stop stop-color="white" stop-opacity=".31"/><stop offset=".55" stop-opacity="0"/><stop offset="1" stop-opacity=".16"/></linearGradient><marker id="tip" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="${ink}"/></marker></defs>${out}</svg>`}
}
