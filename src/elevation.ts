import { add, arcIntersections, bearing, boundsOf, distance, intersection, onArc, polar, radians, scale, wrap,
  type Arc, type Line, type Point } from './geometry.ts'
import { doubleHighTrack, locatedPorts, primitives, segmentEnds, type Entity, type Project, type RailElevation } from './model.ts'
import { endpointKey, portKey, positionTolerance } from './rails.ts'

// TOMIX 3234 lists the body dimensions. NXF2023 documents the 3 mm coupling.
export const slopePiers=Array.from({length:10},(_,index)=>({
  id:`P${index+1}`, name:`P${index+1}（3234）`, body:10+index*5, height:13+index*5,
}))
export const tomixPiers=[...slopePiers,
  {id:'P4-level',name:'P4 水平（3236）',body:25,height:28},
  {id:'P10-level',name:'P10 水平（3235）',body:55,height:58},
]
export const pierDefinition=(id:string|undefined)=>tomixPiers.find(pier=>pier.id===id)

export function singleTrack(entity:Entity) {
  const rail=entity.part?.rail, segment=entity.part?.geometry[0]
  return rail?.ports.length===2&&rail.paths.length===1&&entity.part?.geometry.length===1&&
    (segment?.kind==='line'||segment?.kind==='arc')?segment:undefined
}
export function supportsPcPiers(entity:Entity) {
  const part=entity.part
  return !!part&&part.manufacturer==='TOMIX'&&part.rail?.source.state==='verified'&&
    /^H[SC].+-PC\(F\)$/.test(part.model)&&!!singleTrack(entity)
}
export function validElevation(entity:Entity,{start,end,startPier,endPier,supportPlan}:RailElevation) {
  const double=doubleHighTrack(entity.part)
  if(!entity.part?.rail||!Number.isFinite(start)||!Number.isFinite(end)||Math.min(start,end)<0||
    Math.max(start,end)>1e12||(start!==end&&!singleTrack(entity)&&!double)||(supportPlan&&!double))return false
  const fits=(id:string|undefined,height:number)=>!id||
    (supportsPcPiers(entity)&&pierDefinition(id)?.height===height&&(!id.endsWith('-level')||start===end))
  return fits(startPier,start)&&fits(endPier,end)
}
function stations(entity:Entity) {
  const ports=locatedPorts(entity), paths=doubleHighTrack(entity.part)
  const groups=paths?[paths.map(path=>path.from),paths.map(path=>path.to)].map(ids=>ports.filter(port=>ids.includes(port.id))):
    ports.map(port=>[port])
  return groups.map((members,index)=>({
    entity:entity.id, id:members.map(port=>port.id).join('/'), keys:members.map(portKey), index,
    at:scale(members.reduce((point,port)=>add(point,port.at),{x:0,y:0}),1/members.length),
  }))
}
export function orderedHighTrack(project:Project, selected:Entity[]) {
  const double=!!doubleHighTrack(selected[0]?.part)
  if(!selected.length||selected.some(entity=>double?!doubleHighTrack(entity.part):!supportsPcPiers(entity)))
    throw new Error('単線高架橋付PCレール（HS・HC）か、高架対応の複線レール（DS・DC）のどちらかを選択してください')
  const entities=new Map(selected.map(entity=>[entity.id,entity]))
  const neighbors=new Map<string,{entity:string;port:string}>()
  for(const {a,b} of project.connections)if(entities.has(a.entity)&&entities.has(b.entity)){
    neighbors.set(endpointKey(a),b);neighbors.set(endpointKey(b),a)
  }
  const groups=new Map(selected.map(entity=>[entity.id,stations(entity)]))
  const all=[...groups.values()].flat()
  const byPort=new Map(all.flatMap(group=>group.keys.map(key=>[key,group] as const)))
  const links=new Map<typeof all[number],typeof all[number]>()
  for(const group of all){
    const targets=group.keys.map(key=>{
      const mate=neighbors.get(key)
      return mate?byPort.get(endpointKey(mate)):undefined
    })
    const target=targets.find(link=>link)
    if(!target)continue
    if(targets.some(link=>link!==target))throw new Error('複線の両方の線路を同じ継ぎ目で接続してください')
    links.set(group,target)
  }
  const ends=all.filter(group=>!links.has(group))
  if(ends.length!==2)throw new Error('接続された一本道を選択してください')
  const chain:{entity:Entity;forward:boolean}[]=[]
  let current:typeof all[number]|undefined=ends[0]
  while(current&&chain.length<selected.length){
    const entity=entities.get(current.entity)!
    const forward=current.index===0
    chain.push({entity,forward})
    current=links.get(groups.get(entity.id)![forward?1:0])
  }
  if(chain.length!==selected.length||current)throw new Error('接続された一本道を選択してください')
  return {chain,ends,double}
}

export function planDoubleSupports(chain:ReturnType<typeof orderedHighTrack>['chain'],first:number,target:number,rise:number,reverse:boolean) {
  if(![first,target,rise].every(Number.isFinite)||first<0||target<first||rise<=0)
    throw new Error('開始高さ以上の目標高さと、正の上り幅を指定してください')
  const steps=Math.ceil(Math.max(0,(target-first)/rise-1e-10))
  if(steps>chain.length)throw new Error(`目標まで上げるには、レールがあと${steps-chain.length}本必要です`)
  const order=reverse?[...chain].reverse():chain
  return new Map<string,RailElevation>(order.map(({entity,forward},index)=>{
    const a=index<steps?first+rise*index:target
    const b=index+1<steps?first+rise*(index+1):target
    const [start,end]=forward!==reverse?[a,b]:[b,a]
    return [entity.id,{start,end,supportPlan:true}]
  }))
}
export function pierSequence(chain:ReturnType<typeof orderedHighTrack>['chain'],first:number,target:number,reverse:boolean) {
  if(!slopePiers[first-1]||!slopePiers[target-1])throw new Error('P1〜P10の高さを選択してください')
  if(target<first)throw new Error('下り勾配にする場合は、低い側が開始端になるよう方向を切り替えてください')
  const steps=target-first
  if(steps>chain.length)
    throw new Error(`目標の高さまで1段ずつ上げるには、レールがあと${steps-chain.length}本必要です`)
  const order=reverse?[...chain].reverse():chain
  const pierAt=(index:number)=>slopePiers[Math.min(first-1+index,target-1)]
  return new Map<string,RailElevation>(order.map(({entity,forward},index)=>{
    const a=pierAt(index),b=pierAt(index+1)
    const [start,end]=forward!==reverse?[a,b]:[b,a]
    const height={start:start.height,end:end.height}
    return [entity.id,doubleHighTrack(entity.part)?{...height,supportPlan:true}:
      {...height,startPier:start.id,endPier:end.id}]
  }))
}

export type SupportLabelMode='p'|'mm'
function supportLabel(height:number,pier:string|undefined,mode:SupportLabelMode) {
  if(mode==='mm')return `${Number(height.toFixed(2))} mm`
  if(pier)return pier.split('-')[0]
  return slopePiers.reduce((best,item)=>
    Math.abs(item.height-height)<Math.abs(best.height-height)?item:best).id
}
export function supportMarks(entities:Entity[],connections:Project['connections'],mode:SupportLabelMode='p') {
  const groups=entities.flatMap(entity=>{
    const elevation=entity.elevation
    if(!elevation||(!elevation.startPier&&!elevation.endPier&&!elevation.supportPlan))return []
    return stations(entity).flatMap(group=>{
      const {index,keys}=group
      const pier=index===0?elevation.startPier:elevation.endPier
      const height=index===0?elevation.start:elevation.end
      if(!pier&&!(elevation.supportPlan&&height>0))return []
      return [{...group,key:keys[0],label:supportLabel(height,pier,mode)}]
    })
  })
  const byPort=new Map(groups.flatMap(group=>group.keys.map(key=>[key,group] as const)))
  const joints=new Map<string,string>()
  for(const {a,b} of connections){
    const first=byPort.get(endpointKey(a)),second=byPort.get(endpointKey(b))
    if(!first||!second||first.keys.length!==second.keys.length)continue
    const [key,other]=[first.key,second.key].sort()
    joints.set(other,key)
  }
  const marks=new Map<string,{at:Point; label:string; owners:string[]}>()
  for(const {key,at,label,entity} of groups){
    const joint=joints.get(key)??key,mark=marks.get(joint)
    if(mark){
      mark.owners.push(entity)
      if(!mark.label.split('/').includes(label))mark.label+='/'+label
    }else marks.set(joint,{at,label,owners:[entity]})
  }
  return [...marks.values()]
}

type Segment=Line|Arc
function crossings(a:Segment,b:Segment):Point[] {
  if(a.kind==='line'&&b.kind==='line'){
    const point=intersection(a,b)
    return point?[point]:[]
  }
  if(a.kind==='line'&&b.kind==='arc')return arcIntersections(a,b)
  if(a.kind==='arc'&&b.kind==='line')return arcIntersections(b,a)
  if(a.kind!=='arc'||b.kind!=='arc')return []
  const spacing=distance(a.center,b.center)
  if(!spacing||spacing>a.radius+b.radius||spacing<Math.abs(a.radius-b.radius))return []
  const along=(a.radius**2-b.radius**2+spacing**2)/(2*spacing)
  const rise=Math.sqrt(Math.max(0,a.radius**2-along**2)), angle=bearing(a.center,b.center)
  const center=add(a.center,polar(along,angle))
  return (rise?[add(center,polar(rise,angle+90)),add(center,polar(rise,angle-90))]:[center])
    .filter(point=>onArc(a,bearing(a.center,point))&&onArc(b,bearing(b.center,point)))
}
export function gradePercent(entity:Entity) {
  const segment=singleTrack(entity), elevation=entity.elevation
  const paths=doubleHighTrack(entity.part)
  const geometry=segment?[segment]:paths?entity.part!.geometry:[]
  if(!geometry.length||!elevation)return 0
  const length=Math.min(...geometry.map(p=>p.kind==='line'?distance(p.a,p.b):
    p.kind==='arc'?p.radius*Math.abs(radians(p.sweep)):Infinity))
  return (elevation.end-elevation.start)/length*100
}
function heightAt(entity:Entity,segment:Segment,at:Point) {
  const elevation=entity.elevation
  if(!elevation||elevation.start===elevation.end)return elevation?.start??0
  const ends=segmentEnds(segment)!
  const ports=locatedPorts(entity)
  const first=ports.find(port=>distance(port.at,ends[0].at)<=positionTolerance)
  const last=ports.find(port=>distance(port.at,ends[1].at)<=positionTolerance)
  const fraction=segment.kind==='line'?distance(at,segment.a)/distance(segment.a,segment.b):
    (distance(at,ends[0].at)<=positionTolerance?0:
      wrap((bearing(segment.center,at)-segment.start)*Math.sign(segment.sweep))/Math.abs(segment.sweep))
  return first&&last?first.height+(last.height-first.height)*fraction:elevation.start
}
export function inspectElevation(project:Project) {
  const visible=new Set(project.layers.filter(layer=>layer.visible).map(layer=>layer.id))
  const rails=project.entities.filter(entity=>entity.part?.rail&&visible.has(entity.layer))
  const ports=new Map(rails.flatMap(locatedPorts).map(port=>[portKey(port),port]))
  const connections=new Map<string,Point[]>()
  const joints=project.connections.flatMap(({a,b})=>{
    const first=ports.get(endpointKey(a)),second=ports.get(endpointKey(b))
    if(first&&second){
      const key=railPair(a.entity,b.entity), points=connections.get(key)??[]
      points.push(first.at)
      connections.set(key,points)
    }
    return first&&second&&Math.abs(first.height-second.height)>positionTolerance?[{first,second}]:[]
  })
  const segments=rails.flatMap(entity=>primitives(entity).flatMap(segment=>{
    if(segment.kind!=='line'&&segment.kind!=='arc')return []
    return [{entity,segment,bounds:boundsOf([segment])!}]
  })).sort((a,b)=>a.bounds.min.x-b.bounds.min.x)
  const overlaps:{at:Point; a:Entity; b:Entity; heightA:number; heightB:number}[]=[]
  for(const [index,a] of segments.entries())for(let i=index+1;i<segments.length;i++){
    const b=segments[i]
    if(b.bounds.min.x>a.bounds.max.x+positionTolerance)break
    if(a.entity===b.entity||a.bounds.max.y<b.bounds.min.y||b.bounds.max.y<a.bounds.min.y)continue
    for(const at of crossings(a.segment,b.segment)){
      if(connections.get(railPair(a.entity.id,b.entity.id))?.some(point=>distance(at,point)<=positionTolerance))continue
      if(overlaps.some(x=>((x.a===a.entity&&x.b===b.entity)||(x.a===b.entity&&x.b===a.entity))&&
        distance(x.at,at)<=positionTolerance))continue
      overlaps.push({at,a:a.entity,b:b.entity,heightA:heightAt(a.entity,a.segment,at),heightB:heightAt(b.entity,b.segment,at)})
    }
  }
  return {overlaps,joints}
}
const railPair=(a:string,b:string)=>JSON.stringify(a<b?[a,b]:[b,a])
