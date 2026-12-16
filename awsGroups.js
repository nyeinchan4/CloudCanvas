// AWS group presets in the order of the reference palette. Keep the native mxGraph styles for export.
const container="points=[[0,0],[0.25,0],[0.5,0],[0.75,0],[1,0],[1,0.25],[1,0.5],[1,0.75],[1,1],[0.75,1],[0.5,1],[0.25,1],[0,1],[0,0.75],[0,0.5],[0,0.25]];outlineConnect=0;gradientColor=none;html=1;whiteSpace=wrap;fontSize=12;fontStyle=0;container=1;pointerEvents=0;collapsible=0;recursiveResize=0;"
const presets=[
 ["AWS Cloud Alt",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_aws_cloud_alt;strokeColor=#232F3E;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#232F3E;dashed=0;","AWS Cloud"],
 ["AWS Cloud",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_aws_cloud;strokeColor=#232F3E;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#232F3E;dashed=0;"],
 ["Region",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_region;strokeColor=#00A4A6;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#147EBA;dashed=1;"],
 ["Availability Zone","fillColor=none;strokeColor=#147EBA;dashed=1;verticalAlign=top;fontStyle=0;fontColor=#147EBA;whiteSpace=wrap;html=1;"],
 ["Security group","fillColor=none;strokeColor=#DD3522;verticalAlign=top;fontStyle=0;fontColor=#DD3522;whiteSpace=wrap;html=1;"],
 ["Auto Scaling group",container+"shape=mxgraph.aws4.groupCenter;grIcon=mxgraph.aws4.group_auto_scaling_group;grStroke=1;strokeColor=#D86613;fillColor=none;verticalAlign=top;align=center;fontColor=#D86613;dashed=1;spacingTop=25;"],
 ["VPC",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_vpc2;strokeColor=#8C4FFF;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#AAB7B8;dashed=0;"],
 ["Private subnet",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_security_group;grStroke=0;strokeColor=#00A4A6;fillColor=#E6F6F7;verticalAlign=top;align=left;spacingLeft=30;fontColor=#147EBA;dashed=0;"],
 ["Public subnet",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_security_group;grStroke=0;strokeColor=#7AA116;fillColor=#F2F6E8;verticalAlign=top;align=left;spacingLeft=30;fontColor=#248814;dashed=0;"],
 ["Server contents",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_on_premise;strokeColor=#7D8998;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#5A6C86;dashed=0;"],
 ["Corporate data center",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_corporate_data_center;strokeColor=#7D8998;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#5A6C86;dashed=0;"],
 ["Elastic Beanstalk container",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_elastic_beanstalk;strokeColor=#D86613;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#D86613;dashed=0;"],
 ["EC2 instance contents",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_ec2_instance_contents;strokeColor=#D86613;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#D86613;dashed=0;"],
 ["Spot Fleet",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_spot_fleet;strokeColor=#D86613;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#D86613;dashed=0;"],
 ["AWS Step Functions workflow",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_aws_step_functions_workflow;strokeColor=#CD2264;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#CD2264;dashed=0;"],
 ["AWS Account",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_account;strokeColor=#CD2264;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#CD2264;dashed=0;"],
 ["AWS Iot Greengrass Deployment",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_iot_greengrass_deployment;strokeColor=#7AA116;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#3F8624;dashed=0;","AWS Iot\nGreengrass\nDeployment"],
 ["AWS Iot Greengrass",container+"shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_iot_greengrass;strokeColor=#7AA116;fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=#3F8624;dashed=0;","AWS Iot\nGreengrass"],
 ["Generic group","fillColor=none;strokeColor=#5A6C86;dashed=1;verticalAlign=top;fontStyle=0;fontColor=#5A6C86;whiteSpace=wrap;html=1;"],
 ["Generic group filled","fillColor=#EFF0F3;strokeColor=none;dashed=0;verticalAlign=top;fontStyle=0;fontColor=#232F3D;whiteSpace=wrap;html=1;","Generic group"],
]
for(const [name,key,color] of [['Subnet','subnet','#00A4A6'],['Elastic Load Balancing','elastic_load_balancing','#CD2264'],['VPC alternate','vpc','#8C4FFF']]){
 presets.push([name,container+'shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_'+key+';strokeColor='+color+';fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor='+color+';dashed=0;'])
}
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
const fields=style=>Object.fromEntries(style.split(';').filter(Boolean).map(v=>v.split('=')))
const paint=v=>v==='none'?'transparent':v
export const styles=presets.map(([name,style,label=name],i)=>{
 const s=fields(style)
 return {id:'aws-frame-v2-'+i,name,label,style,key:s.grIcon,center:s.align!=='left',color:s.strokeColor,ink:s.fontColor,
  border:s.grStroke==='0'?'transparent':paint(s.strokeColor),fill:paint(s.fillColor),dashed:s.dashed==='1',
  terms:('aws groups '+name+' '+(s.grIcon||'').replaceAll('_',' ')+(name==='Availability Zone'?' az':'')+(name==='VPC'?' virtual private cloud':'')).toLowerCase()}
})
export function awsGroups(icons){
 const symbols=new Map(icons.map(i=>[norm(i.name),i.svg]))
 return styles.map(item=>{
  if(!item.key)return item
  const raw=symbols.get(norm(item.key.split('.').pop()))
  // These stencil paths already contain the square and the cutout glyph.
  // Remove the service catalog's rounded tile and its inset.
  const svg=raw.replace('viewBox="0 0 64 64"','viewBox="8.5 8.5 47 47"')
   .replace(/<rect[^>]*\/>/,'<rect width="64" height="64" fill="white"/>')
   .replace('<g fill="white"','<g fill="'+item.color+'"')
  return {...item,svg}
 })
}
export function matchGroup(items,s,label){
 if(!items||s.verticalAlign!=='top')return
 if(s.grIcon){
  const candidates=items.filter(i=>i.key===s.grIcon)
  return candidates.find(i=>i.color.toLowerCase()===s.strokeColor?.toLowerCase())||candidates[0]
 }
 return items.find(i=>!i.key&&i.label===label&&i.color===s.strokeColor)
}
export function groupParts(item,x,y,fontFamily=2,width=130,height=130,label=item.label){
 const left=x-width/2,top=y-height/2,side=25
 const customData={awsFrame:item.id}
 const parts=[{type:'rectangle',x:left,y:top,width,height,strokeWidth:1,strokeColor:item.border,strokeStyle:item.dashed?'dashed':'solid',backgroundColor:item.fill,fillStyle:'solid',roughness:0,roundness:null,customData}]
 if(item.svg)parts.push({type:'image',fileId:item.id,x:item.center?x-side/2:left,y:top,width:side,height:side,status:'saved',customData})
 if(label){
  const space=width-(item.center?6:36)
  const lines=[]
  for(const line of label.split('\n')){
   let row=''
   for(const word of line.split(' ')){
    if(row&&(row+' '+word).length*6.1>space){lines.push(row);row=''}
    row+=(row?' ':'')+word
   }
   lines.push(row)
  }
  const text=lines.join('\n')
  parts.push({type:'text',text,x:item.center?x:left+32,y:top+(item.center&&item.svg?28:3),textAlign:item.center?'center':'left',fontSize:12,fontFamily,strokeColor:item.ink,roughness:0,customData:{...customData,label,text}})
 }
 return parts
}
