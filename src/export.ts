import { add, angleError, arcPoint, bearing, boundsOf, dimensionParts, distance, line, polar, radians, scale,
  type Arc, type Bounds, type Primitive } from './geometry.ts'
import { ballastWidth, drawings, forEachSleeper, overlap } from './canvas.ts'
import { locatedPorts, type Project } from './model.ts'
import { jointLines } from './rails.ts'

export const pointsPerMm=72/25.4
export type ExportItem={shape:Primitive;color:string;width?:number}
export const exportLineWidth=.35
export type Paper={width:number;height:number;margin:number;denominator:number;bounds:Bounds}
export class PaperOverflow extends Error {}
export function exportItems(project:Project, ids?:Set<string>, annotations=true, labels=true, joints=false):ExportItem[]{
  const visible=drawings(project).filter(d=>!ids||ids.has(d.entity.id))
  const outlines:ExportItem[]=[], beds:ExportItem[]=[], sleepers:ExportItem[]=[], rails:ExportItem[]=[]
  const general:ExportItem[]=[], marks:ExportItem[]=[], text:ExportItem[]=[]
  for(const {track,items,entity} of visible){
    if(track){
      const width=ballastWidth(track.gauge)
      for(const shape of track.center){
        outlines.push({shape,color:'#78858c',width})
        beds.push({shape,color:'#dce2e5',width:width*.88})
      }
      forEachSleeper(track,(a,b)=>sleepers.push({shape:line(a,b),color:'#879399',width:track.gauge*.13}))
      for(const shape of track.rails)rails.push({shape,color:'#26323a',width:track.gauge*.095})
      const model=entity.part?.model.trim()
      if(labels&&model&&track.center.length)text.push({shape:railLabel(track.center,track.gauge,model),color:'#123c57'})
    } else for(const item of items){
      const parts=item.kind==='dimension'?(annotations?dimensionParts(item):[]):
        item.kind==='text'&&!annotations?[]:[item]
      for(const shape of parts)(shape.kind==='text'?text:general).push({shape,color:'#394652'})
    }
  }
  if(joints) for(const shape of jointLines(project.connections,visible.flatMap(d=>locatedPorts(d.entity))))
    marks.push({shape,color:'#26323a',width:.45})
  // Furniture and building edges stay visible where they overlap the track footprint.
  return [...outlines,...beds,...sleepers,...rails,...marks,...general,...text]
}
function railLabel(center:(Extract<Primitive,{kind:'line'}>|Arc)[],gauge:number,model:string):Primitive {
  const length=(p:typeof center[number])=>p.kind==='line'?distance(p.a,p.b):p.radius*Math.abs(radians(p.sweep))
  const path=center.reduce((longest,p)=>length(p)>length(longest)?p:longest)
  const size=Math.max(5,Math.min(12,gauge*1.2,length(path)/(Math.max(1,model.length)*.55)))
  const radial=path.kind==='arc'?path.start+path.sweep/2:0
  const tangent=path.kind==='arc'?radial+Math.sign(path.sweep)*90:bearing(path.a,path.b)
  const midpoint=path.kind==='arc'?arcPoint(path,radial):scale(add(path.a,path.b),.5)
  const heading=angleError(tangent)
  const angle=heading>90||heading<-90?angleError(heading+180):heading
  const offset=path.kind==='arc'?radial:angle+90
  const labelCenter=add(midpoint,polar(ballastWidth(gauge)/2+size*.8,offset))
  const at=add(labelCenter,add(polar(-model.length*size*.27,angle),polar(-size*.28,angle+90)))
  return {kind:'text',text:model,size,angle,at}
}
export function limits(items:ExportItem[]):Bounds {
  let bounds:Bounds|undefined
  for(const item of items){
    const b=itemBounds(item)
    if(!b)continue
    if(!bounds){bounds=b;continue}
    bounds.min.x=Math.min(bounds.min.x,b.min.x);bounds.min.y=Math.min(bounds.min.y,b.min.y)
    bounds.max.x=Math.max(bounds.max.x,b.max.x);bounds.max.y=Math.max(bounds.max.y,b.max.y)
  }
  if(!bounds)throw new Error('出力対象の図形がありません')
  return bounds
}
function itemBounds({shape,width}:ExportItem) {
  const b=boundsOf([shape])
  if(!b||!width)return b
  // Wide stroke paths use flat ends in every output format.
  if(shape.kind==='line'){
    const offset=polar(width/2,bearing(shape.a,shape.b)+90)
    const x=Math.abs(offset.x),y=Math.abs(offset.y)
    return {min:{x:b.min.x-x,y:b.min.y-y},max:{x:b.max.x+x,y:b.max.y+y}}
  }
  if(shape.kind==='arc'){
    const radii=[Math.max(0,shape.radius-width/2),shape.radius+width/2]
    const outer=boundsOf(radii.map(radius=>({...shape,radius})))
    return outer??b
  }
  return b
}
export function plan(bounds:Bounds,width:number,height:number,margin:number,denominator:number):Paper {
  const w=bounds.max.x-bounds.min.x, h=bounds.max.y-bounds.min.y
  if(![w,h,width,height,margin,denominator].every(Number.isFinite)||w<0||h<0||
    margin<0||width<=margin*2||height<=margin*2||denominator<0)
    throw new Error('用紙・範囲・余白・縮尺の値を確認してください')
  const scale=denominator||Math.max(w/(width-2*margin),h/(height-2*margin),.001)
  if(w/scale>width-2*margin+1e-8||h/scale>height-2*margin+1e-8)
    throw new PaperOverflow('指定した縮尺では用紙に収まりません')
  return {width,height,margin,denominator:scale,bounds}
}
export function orientedPaper(bounds:Bounds,width:number,height:number,margin:number,denominator:number,
  orientation:'auto'|'portrait'|'landscape') {
  const short=Math.min(width,height),long=Math.max(width,height)
  if(orientation==='portrait')return plan(bounds,short,long,margin,denominator)
  if(orientation==='landscape')return plan(bounds,long,short,margin,denominator)
  const portrait=plan(bounds,short,long,margin,0), landscape=plan(bounds,long,short,margin,0)
  const best=portrait.denominator<=landscape.denominator?portrait:landscape
  return denominator===0?best:plan(bounds,best.width,best.height,margin,denominator)
}
export function paperBounds(paper:Paper):Bounds {
  const {bounds,width,height,denominator}=paper
  const x=(bounds.min.x+bounds.max.x)/2,y=(bounds.min.y+bounds.max.y)/2
  const w=width*denominator/2,h=height*denominator/2
  return {min:{x:x-w,y:y-h},max:{x:x+w,y:y+h}}
}
const esc=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!))
export function svg(items:ExportItem[],bounds:Bounds) {
  const w=Math.max(.01,bounds.max.x-bounds.min.x),h=Math.max(.01,bounds.max.y-bounds.min.y)
  const x=(x:number)=>x-bounds.min.x,y=(y:number)=>bounds.max.y-y
  const content=items.map(({shape:p,color,width})=>{
    const stroke=`stroke="${color}"${width?` stroke-width="${width}"`:''}`
    switch(p.kind){
      case 'line': return `<path ${stroke} d="M${x(p.a.x)} ${y(p.a.y)}L${x(p.b.x)} ${y(p.b.y)}"/>`
      case 'point':return `<circle cx="${x(p.at.x)}" cy="${y(p.at.y)}" r=".5" fill="${color}"/>`
      case 'text':return `<text x="${x(p.at.x)}" y="${y(p.at.y)}" transform="rotate(${-p.angle} ${x(p.at.x)} ${y(p.at.y)})" fill="${color}" font-family="sans-serif" font-size="${p.size}">${esc(p.text)}</text>`
      case 'arc': {
        const start=arcPoint(p,p.start), half=arcPoint(p,p.start+p.sweep/2), end=arcPoint(p,p.start+p.sweep)
        const arc=(q:typeof end)=>`A${p.radius} ${p.radius} 0 0 ${p.sweep>0?0:1} ${x(q.x)} ${y(q.y)}`
        return `<path ${stroke} d="M${x(start.x)} ${y(start.y)}${arc(half)}${arc(end)}"/>`
      }
      case 'dimension':return ''
    }
  }).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" fill="none" stroke-width="${exportLineWidth}" stroke-linecap="butt">\n${content}\n</svg>`
}
export function partCounts(project:Project,railsOnly=false) {
  const counts=new Map<string,{manufacturer:string;model:string;name:string;kind:string;count:number}>()
  for(const entity of project.entities){
    const part=entity.part
    if(!part||railsOnly&&!part.rail)continue
    const state=part.rail?.source.state
    const kind=state==='test'?'試験用':state==='verified'?'標準':'自作'
    const {manufacturer,model,name}=part
    const key=JSON.stringify([part.id,manufacturer,model,name,kind]), row=counts.get(key)
    if(row)row.count++
    else counts.set(key,{manufacturer,model,name,kind,count:1})
  }
  return [...counts.values()].sort((a,b)=>a.manufacturer.localeCompare(b.manufacturer,'ja')||
    a.model.localeCompare(b.model,'ja',{numeric:true})||a.name.localeCompare(b.name,'ja'))
}
export function csv(project:Project,railsOnly=false) {
  const quote=(value:string)=>'"'+(/^[=+\-@\t\r\n]/.test(value)?"'"+value:value).replaceAll('"','""')+'"'
  return '\uFEFFメーカー,型番,部品名,数量,区分\r\n'+partCounts(project,railsOnly).map(({manufacturer,model,name,kind,count})=>
    [quote(manufacturer),quote(model),quote(name),String(count),quote(kind)].join(',')).join('\r\n')+'\r\n'
}
export function segments(p:Arc) {
  const count=Math.ceil(Math.abs(p.sweep)/30)
  return Array.from({length:count},(_,i)=>{
    const step=p.sweep/count,start=p.start+i*step,end=start+step
    const a=arcPoint(p,start), b=arcPoint(p,end)
    const tangent=(4/3)*Math.tan(radians(step)/4)*p.radius
    return {a,b,c:add(a,polar(tangent,start+90)),d:add(b,polar(-tangent,end+90))}
  })
}
export function inBounds(items:ExportItem[],bounds:Bounds) {
  return items.filter(item=>{const b=itemBounds(item);return b&&overlap(b,bounds)})
}

