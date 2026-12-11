import { add, arcPoint, boundsOf, dimensionParts, polar, radians, type Arc, type Bounds, type Primitive } from './geometry.ts'
import { drawings, overlap } from './canvas.ts'
import { locatedPorts, type Project } from './model.ts'
import { jointLines } from './rails.ts'

export const pointsPerMm=72/25.4
export type ExportItem={shape:Primitive;color:string}
export type Paper={width:number;height:number;margin:number;denominator:number;bounds:Bounds}
export class PaperOverflow extends Error {}
export function exportItems(project:Project, ids?:Set<string>, annotations=true, labels=false, joints=false):ExportItem[]{
  const visible=drawings(project).filter(d=>!ids||ids.has(d.entity.id))
  const result=visible.flatMap(d=>{
    const items=d.items.flatMap(p=>p.kind==='dimension'?(annotations?dimensionParts(p):[]):
      p.kind==='text'&&!annotations?[]:[p])
    if(labels && d.entity.part)items.push({kind:'text',at:d.entity.pose,text:d.entity.part.model||d.entity.part.name,size:7,angle:0})
    return items.map(shape=>({shape,color:d.layer.color}))
  })
  if(joints) for(const shape of jointLines(project.connections,visible.flatMap(d=>locatedPorts(d.entity))))
    result.push({shape,color:'#526576'})
  return result
}
export function limits(items:ExportItem[]):Bounds {
  const bounds=boundsOf(items.map(item=>item.shape))
  if(!bounds)throw new Error('出力対象の図形がありません')
  return bounds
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
  const content=items.map(({shape:p,color})=>{
    switch(p.kind){
      case 'line': return `<path stroke="${color}" d="M${x(p.a.x)} ${y(p.a.y)}L${x(p.b.x)} ${y(p.b.y)}"/>`
      case 'point':return `<circle cx="${x(p.at.x)}" cy="${y(p.at.y)}" r=".5" fill="${color}"/>`
      case 'text':return `<text x="${x(p.at.x)}" y="${y(p.at.y)}" transform="rotate(${-p.angle} ${x(p.at.x)} ${y(p.at.y)})" fill="${color}" font-family="sans-serif" font-size="${p.size}">${esc(p.text)}</text>`
      case 'arc': {
        const start=arcPoint(p,p.start), half=arcPoint(p,p.start+p.sweep/2), end=arcPoint(p,p.start+p.sweep)
        const arc=(q:typeof end)=>`A${p.radius} ${p.radius} 0 0 ${p.sweep>0?0:1} ${x(q.x)} ${y(q.y)}`
        return `<path stroke="${color}" d="M${x(start.x)} ${y(start.y)}${arc(half)}${arc(end)}"/>`
      }
      case 'dimension':return ''
    }
  }).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" fill="none" stroke-width=".25">\n${content}\n</svg>`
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
  return items.filter(item=>{const b=boundsOf([item.shape]);return b&&overlap(b,bounds)})
}

