import { arcPoint, bearing, distance, line, place, transform, type Point, type Pose, type Primitive } from './geometry.ts'

export type Port = { id: string; at: Point; angle: number; standard: string }
export type BridgeStyle = 'truss' | 'bowstring' | 'concrete'
export type Rail = { gauge: number; ports: Port[]; paths: { from: string; to: string; segments: number[] }[];
  envelope?: { width: number; source: string };
  bridgeStyle?: BridgeStyle;
  source: { state: 'test' | 'user' | 'verified'; file?: string; page?: number; url?: string; evidence?: string } }
export type Part = { id: string; revision: number; name: string; category: string;
  manufacturer: string; model: string; description: string; geometry: Primitive[]; rail?: Rail }
export type RailElevation = { start: number; end: number; startPier?: string; endPier?: string; supportPlan?:true }
export type Entity = { id: string; layer: string; pose: Pose; geometry: Primitive[]; part?: Part; group?: string;
  elevation?: RailElevation }
export type Layer = { id: string; name: string; color: string; visible: boolean; locked: boolean }
export type Endpoint = { entity: string; port: string }
export type Connection = { a: Endpoint; b: Endpoint }
export type Project = { format: 'railcad-project'; version: 1; name: string; layers: Layer[];
  entities: Entity[]; connections: Connection[] }
export type Library = { format: 'railcad-library'; version: 1; parts: Part[]; favorites: string[] }
export const origin: Pose = { x: 0, y: 0, angle: 0 }
export const uid = () => crypto.randomUUID()
export const emptyLibrary = (): Library => ({format:'railcad-library',version:1,parts:[],favorites:[]})
export const emptyProject = (): Project => ({
  format: 'railcad-project', version: 1, name: '無題', entities: [], connections: [],
  layers: [
    { id: 'room', name: '部屋・壁', color: '#b6cbd8', visible: true, locked: false },
    { id: 'furniture', name: '家具', color: '#9acbc8', visible: true, locked: false },
    { id: 'board', name: 'レイアウトボード', color: '#dec18d', visible: true, locked: false },
    { id: 'rail', name: 'レール', color: '#9bd5a8', visible: true, locked: false },
    { id: 'notes', name: '寸法・注記', color: '#f0c684', visible: true, locked: false },
  ],
})
export const primitives = (entity: Entity) =>
  (entity.part?.geometry ?? entity.geometry).map(p => place(p,entity.pose))
export function doubleHighTrack(part:Part|undefined) {
  if(part?.manufacturer!=='TOMIX'||part.rail?.source.state!=='verified'||
    !/^D[SC][0-9.\-]+(?:-SL)?\(F\)$/.test(part.model)||
    part.rail.ports.length!==4||part.rail.paths.length!==2||part.geometry.length!==2||
    !part.rail.paths.every(path=>path.segments.length===1))return
  return part.rail.paths
}
export function locatedPorts(entity: Entity) {
  const rail=entity.part?.rail
  if(!rail)return []
  const elevation=entity.elevation, routes=elevation?doubleHighTrack(entity.part):undefined
  return rail.ports.map((port,index)=>{
    const start=routes?routes.some(path=>path.from===port.id):index===0
    return {...port,at:transform(port.at,entity.pose),angle:port.angle+entity.pose.angle,
      entity:entity.id,gauge:rail.gauge,height:(start?elevation?.start:elevation?.end)??0}
  })
}
export type LocatedPort = ReturnType<typeof locatedPorts>[number]
export function segmentEnds(p: Primitive): [Omit<Port,'id'|'standard'>,Omit<Port,'id'|'standard'>] | undefined {
  if (p.kind==='line' && distance(p.a,p.b)>0)
    return [{at:p.a,angle:bearing(p.b,p.a)},{at:p.b,angle:bearing(p.a,p.b)}]
  if (p.kind==='arc' && Math.abs(p.sweep)<360) {
    const end=p.start+p.sweep, direction=Math.sign(p.sweep)
    return [{at:arcPoint(p,p.start),angle:p.start-90*direction},
      {at:arcPoint(p,end),angle:end+90*direction}]
  }
}
export function straight(length: number) { return line(origin,{x:length,y:0}) }
export class History {
  private past: Project[] = []
  private future: Project[] = []
  project: Project
  constructor(project = emptyProject()) { this.project = project }
  commit(project: Project) {
    this.past.push(this.project)
    if (this.past.length>100) this.past.shift()
    this.project=project
    this.future=[]
  }
  undo() {
    const previous=this.past.pop()
    if (!previous) return false
    this.future.push(this.project); this.project=previous
    return true
  }
  redo() {
    const next=this.future.pop()
    if (!next) return false
    this.past.push(this.project); this.project=next
    return true
  }
}

