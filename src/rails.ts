import { add, angleError, distance, line, polar, sub, transform, wrap, type Point, type Pose } from './geometry.ts'
import { locatedPorts, origin, segmentEnds, type Connection, type Endpoint, type LocatedPort, type Port, type Project } from './model.ts'

export const positionTolerance = 1e-6
export const angleTolerance = 1e-6
export const snapReleasePixels = 21
const snapCapturePixels = 14
const snapHoldAdvantage = 3
export const endpointKey = (e: Endpoint) => JSON.stringify([e.entity,e.port])
export const compatible = (a: LocatedPort, b: LocatedPort) =>
  a.entity!==b.entity && a.gauge===b.gauge && a.standard!=='' && a.standard===b.standard
export const errors = (a: LocatedPort, b: LocatedPort) =>
  ({ distance:distance(a.at,b.at), angle:Math.abs(angleError(a.angle-b.angle-180)) })
export function aligned(a: LocatedPort,b: LocatedPort) {
  const error=errors(a,b)
  return compatible(a,b) && error.distance<=positionTolerance && error.angle<=angleTolerance
}
export function mate(target: LocatedPort, local: Port): Pose {
  const angle=wrap(target.angle+180-local.angle)
  return placePortAt(target.at,local,angle)
}
export function placePortAt(at: Point, local: Port, angle: number): Pose {
  return { ...sub(at,transform(local.at,{...origin,angle})), angle }
}
export const portKey = (port: LocatedPort) => endpointKey({entity:port.entity,port:port.id})
export class PortIndex {
  private readonly cells=new Map<string,number[]>()
  private readonly ports:LocatedPort[]
  private static readonly cellSize=64
  constructor(ports:LocatedPort[]){
    this.ports=ports
    for(const [index,port] of ports.entries()){
      const key=this.key(port.at.x,port.at.y), cell=this.cells.get(key)
      if(cell)cell.push(index)
      else this.cells.set(key,[index])
    }
  }
  private key(x:number,y:number) {
    return `${Math.floor(x/PortIndex.cellSize)},${Math.floor(y/PortIndex.cellSize)}`
  }
  near(at:Point,radius:number):LocatedPort[] {
    const size=PortIndex.cellSize
    const left=Math.floor((at.x-radius)/size),right=Math.floor((at.x+radius)/size)
    const bottom=Math.floor((at.y-radius)/size),top=Math.floor((at.y+radius)/size)
    const inside=(port:LocatedPort)=>distance(port.at,at)<=radius
    if((right-left+1)*(top-bottom+1)>=this.ports.length)return this.ports.filter(inside)
    const matches:number[]=[]
    for(let x=left;x<=right;x++)for(let y=bottom;y<=top;y++){
      for(const index of this.cells.get(`${x},${y}`)??[])if(inside(this.ports[index]))matches.push(index)
    }
    return matches.sort((a,b)=>a-b).map(index=>this.ports[index])
  }
}
export function checkTrack(ports: LocatedPort[], occupied: Set<string>) {
  const open=ports.filter(port=>!occupied.has(portKey(port)))
  const gapLimit=5, angleLimit=15
  const cell=(x:number,y:number)=>`${x},${y}`
  const cells=new Map<string,LocatedPort[]>()
  for(const port of open){
    const key=cell(Math.floor(port.at.x/gapLimit),Math.floor(port.at.y/gapLimit))
    const bucket=cells.get(key)
    if(bucket)bucket.push(port)
    else cells.set(key,[port])
  }
  const near:{a:LocatedPort;b:LocatedPort}[]=[], paired=new Set<LocatedPort>()
  for(const a of open){
    if(paired.has(a)||!a.standard)continue
    const x=Math.floor(a.at.x/gapLimit),y=Math.floor(a.at.y/gapLimit)
    let best:LocatedPort|undefined, shortest=gapLimit
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      for(const b of cells.get(cell(x+dx,y+dy))??[]){
        if(paired.has(b)||!compatible(a,b))continue
        const error=errors(a,b)
        if(error.distance>shortest||error.angle>angleLimit)continue
        best=b;shortest=error.distance
      }
    }
    if(best){near.push({a,b:best});paired.add(a);paired.add(best)}
  }
  return {open,near}
}
export function jointLines(connections: Connection[], ports: LocatedPort[]) {
  const byKey=new Map(ports.map(port=>[portKey(port),port]))
  return connections.flatMap(({a,b})=>{
    const port=byKey.get(endpointKey(a)), next=byKey.get(endpointKey(b))
    if(!port||!next)return []
    const normal=polar(port.gauge*.76,port.angle+90)
    return [line(sub(port.at,normal),add(port.at,normal))]
  })
}
export function snapTargets(ports: LocatedPort[], occupied: Set<string>, local: Port,
  gauge: number, cursor: Point, zoom: number, previous?: string, manual?: string): LocatedPort[] {
  if (!local.standard) return []
  const candidates=ports.flatMap(port=>{
    const key=portKey(port)
    if(port.standard!==local.standard || port.gauge!==gauge || occupied.has(key)) return []
    const pixels=distance(port.at,cursor)*zoom
    const held=key===previous || key===manual
    return pixels<=(held?snapReleasePixels:snapCapturePixels)?
      [{port,key,pixels,priority:pixels-(held?snapHoldAdvantage:0)}]:[]
  })
  candidates.sort((a,b)=>Number(b.key===manual)-Number(a.key===manual)||a.priority-b.priority||
    a.pixels-b.pixels||a.key.localeCompare(b.key))
  return candidates.map(c=>c.port)
}
export type MoveSnap = { source: LocatedPort; target: LocatedPort; pose: Pose }
export function snapMovedPorts(sources: LocatedPort[], near: (at: Point,radius: number)=>LocatedPort[],
  occupied: ReadonlySet<string>, moving: ReadonlySet<string>, delta: Point, zoom: number, held?: MoveSnap): MoveSnap|undefined {
  let best: {source: LocatedPort; target: LocatedPort; priority: number; angle: number}|undefined
  for(const source of sources){
    if(!source.standard||occupied.has(portKey(source)))continue
    const at=add(source.at,delta)
    for(const target of near(at,snapReleasePixels/zoom)){
      if(moving.has(target.entity)||occupied.has(portKey(target))||!compatible(source,target))continue
      const previous=source===held?.source&&target===held.target
      const pixels=distance(at,target.at)*zoom
      if(pixels>(previous?snapReleasePixels:snapCapturePixels))continue
      const priority=pixels-(previous?snapHoldAdvantage:0)
      const angle=angleError(target.angle+180-source.angle)
      if(!best||priority<best.priority||priority===best.priority&&Math.abs(angle)<Math.abs(best.angle))
        best={source,target,priority,angle}
    }
  }
  if(best)return {source:best.source,target:best.target,pose:placePortAt(best.target.at,best.source,best.angle)}
}
export function connectPlacement(ports: LocatedPort[], targets: LocatedPort[], occupied: Set<string>,
  preferred?: { source: string; sourceEntity?: string; target: string }): Connection[] {
  const used=new Set(occupied)
  const connections: Connection[]=[]
  const endpoint=(p:LocatedPort):Endpoint=>({entity:p.entity,port:p.id})
  const connect=(a:LocatedPort,b:LocatedPort)=>{
    connections.push({a:endpoint(a),b:endpoint(b)})
    used.add(portKey(a));used.add(portKey(b))
  }
  if(preferred){
    const a=ports.find(p=>p.id===preferred.source&&(preferred.sourceEntity===undefined||p.entity===preferred.sourceEntity))
    const b=targets.find(p=>portKey(p)===preferred.target)
    if(a && b && !used.has(portKey(a)) && !used.has(portKey(b)) && aligned(a,b))connect(a,b)
  }
  for(const port of ports){
    if(used.has(portKey(port)))continue
    const match=targets.find(p=>!used.has(portKey(p)) && aligned(port,p))
    if(match)connect(port,match)
  }
  return connections
}
export function connectedPartIds(ids: ReadonlySet<string>,connections: Connection[]): Set<string> {
  const neighbors=new Map<string,string[]>()
  for(const {a,b} of connections){
    const left=neighbors.get(a.entity),right=neighbors.get(b.entity)
    if(left)left.push(b.entity)
    else neighbors.set(a.entity,[b.entity])
    if(right)right.push(a.entity)
    else neighbors.set(b.entity,[a.entity])
  }
  const all=new Set(ids)
  // Set iteration visits newly added neighbors without revisiting existing IDs.
  for(const id of all)for(const neighbor of neighbors.get(id)??[])all.add(neighbor)
  return all
}
export function retainedConnections(project: Project): Connection[] {
  const ports=new Map(project.entities.flatMap(locatedPorts).map(p=>[endpointKey({entity:p.entity,port:p.id}),p]))
  return project.connections.filter(({a,b})=>{
    const p=ports.get(endpointKey(a)), q=ports.get(endpointKey(b))
    return p && q && aligned(p,q)
  })
}
export { segmentEnds }

