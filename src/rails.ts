import { add, angleError, distance, line, polar, sub, transform, wrap, type Point, type Pose } from './geometry.ts'
import { locatedPorts, origin, segmentEnds, type Connection, type Endpoint, type LocatedPort, type Port, type Project } from './model.ts'

export const positionTolerance = 1e-6
export const angleTolerance = 1e-6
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
  const holdAdvantage = 3 // CSS pixels
  const candidates=ports.flatMap(port=>{
    const key=portKey(port)
    if(port.standard!==local.standard || port.gauge!==gauge || occupied.has(key)) return []
    const pixels=distance(port.at,cursor)*zoom
    const held=key===previous || key===manual
    return pixels<=(held?21:14)?[{port,key,pixels,priority:pixels-(held?holdAdvantage:0)}]:[]
  })
  candidates.sort((a,b)=>Number(b.key===manual)-Number(a.key===manual)||a.priority-b.priority||
    a.pixels-b.pixels||a.key.localeCompare(b.key))
  return candidates.map(c=>c.port)
}
export function connectPlacement(ports: LocatedPort[], targets: LocatedPort[], occupied: Set<string>,
  preferred?: { source: string; target: string }): Connection[] {
  const used=new Set(occupied)
  const connections: Connection[]=[]
  const endpoint=(p:LocatedPort):Endpoint=>({entity:p.entity,port:p.id})
  const connect=(a:LocatedPort,b:LocatedPort)=>{
    connections.push({a:endpoint(a),b:endpoint(b)})
    used.add(portKey(a));used.add(portKey(b))
  }
  if(preferred){
    const a=ports.find(p=>p.id===preferred.source),b=targets.find(p=>portKey(p)===preferred.target)
    if(a && b && !used.has(portKey(b)) && aligned(a,b))connect(a,b)
  }
  for(const port of ports){
    if(used.has(portKey(port)))continue
    const match=targets.find(p=>!used.has(portKey(p)) && aligned(port,p))
    if(match)connect(port,match)
  }
  return connections
}
export function retainedConnections(project: Project): Connection[] {
  const ports=new Map(project.entities.flatMap(locatedPorts).map(p=>[endpointKey({entity:p.entity,port:p.id}),p]))
  return project.connections.filter(({a,b})=>{
    const p=ports.get(endpointKey(a)), q=ports.get(endpointKey(b))
    return p && q && aligned(p,q)
  })
}
export { segmentEnds }

