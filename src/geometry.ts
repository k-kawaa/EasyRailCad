export type Point = { x: number; y: number }
export type Pose = Point & { angle: number }
export type Bounds = { min: Point; max: Point }
export type Line = { kind: 'line'; a: Point; b: Point }
export type AlignmentGuide = { axis: 'x' | 'y'; reference: Point }
export function alignmentGuides(cursor: Point, references: Point[], zoom: number, visible: Bounds): AlignmentGuide[] {
  let vertical:Point|undefined,horizontal:Point|undefined
  let closestX=8/zoom,closestY=8/zoom
  const minLength=12/zoom
  for(const point of references) {
    if(point.x<visible.min.x||point.x>visible.max.x||point.y<visible.min.y||point.y>visible.max.y)continue
    const dx=Math.abs(point.x-cursor.x),dy=Math.abs(point.y-cursor.y)
    if(dy>=minLength && (dx<closestX || dx===closestX && vertical && dy<Math.abs(vertical.y-cursor.y))){
      vertical=point;closestX=dx
    }
    if(dx>=minLength && (dy<closestY || dy===closestY && horizontal && dx<Math.abs(horizontal.x-cursor.x))){
      horizontal=point;closestY=dy
    }
  }
  const guides:AlignmentGuide[]=[]
  if(vertical)guides.push({axis:'x',reference:vertical})
  if(horizontal)guides.push({axis:'y',reference:horizontal})
  return guides
}
export type Arc = { kind: 'arc'; center: Point; radius: number; start: number; sweep: number }
export type Primitive = Line | Arc | { kind: 'point'; at: Point } |
  { kind: 'text'; at: Point; text: string; size: number; angle: number } |
  { kind: 'dimension'; a: Point; b: Point; offset: number }
export const radians = (angle: number) => angle * Math.PI / 180
export const degrees = (angle: number) => angle * 180 / Math.PI
export const wrap = (angle: number) => ((angle % 360) + 360) % 360
export const angleError = (angle: number) => ((wrap(angle) + 180) % 360) - 180
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
export const scale = (a: Point, n: number): Point => ({ x: a.x * n, y: a.y * n })
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const bearing = (a: Point, b: Point) => degrees(Math.atan2(b.y - a.y, b.x - a.x))
export const polar = (length: number, angle: number): Point =>
  ({ x: length * Math.cos(radians(angle)), y: length * Math.sin(radians(angle)) })
export function transform(p: Point, pose: Pose): Point {
  const angle = radians(pose.angle), cos = Math.cos(angle), sin = Math.sin(angle)
  return { x: pose.x + p.x*cos - p.y*sin, y: pose.y + p.x*sin + p.y*cos }
}
export const onArc = (arc: Arc, angle: number) =>
  Math.abs(arc.sweep) >= 360 || wrap((angle - arc.start) * Math.sign(arc.sweep)) <= Math.abs(arc.sweep)
export const arcPoint = (arc: Arc, angle: number) => add(arc.center, polar(arc.radius, angle))
export function closestOnSegment(segment: Line|Arc, at: Point): Point {
  if(segment.kind==='line'){
    const direction=sub(segment.b,segment.a), offset=sub(at,segment.a)
    const t=(offset.x*direction.x+offset.y*direction.y)/(direction.x**2+direction.y**2)||0
    return add(segment.a,scale(direction,Math.max(0,Math.min(1,t))))
  }
  const angle=bearing(segment.center,at)
  if(onArc(segment,angle))return arcPoint(segment,angle)
  const start=arcPoint(segment,segment.start),end=arcPoint(segment,segment.start+segment.sweep)
  return distance(at,start)<=distance(at,end)?start:end
}
export const line = (a: Point, b: Point): Line => ({ kind: 'line', a, b })
export type MoveGeometry = { points:Point[]; edges:Line[] }
export function moveGeometry(items:Primitive[]):MoveGeometry {
  const points:Point[]=[],edges:Line[]=[]
  for(const item of items){
    if(item.kind==='line'){points.push(item.a,item.b);edges.push(item)}
    else if(item.kind==='arc')points.push(arcPoint(item,item.start),arcPoint(item,item.start+item.sweep))
    else if(item.kind==='point')points.push(item.at)
    else if(item.kind==='dimension')points.push(item.a,item.b)
  }
  return {points,edges}
}
type MoveAlignment = { delta:Point; mark?:Point; guides?:Line[] }
const dot=(a:Point,b:Point)=>a.x*b.x+a.y*b.y
export function alignMove(source:MoveGeometry,targets:MoveGeometry[],delta:Point,tolerance:number,snapCorners:boolean):MoveAlignment|undefined {
  let best=tolerance, match:MoveAlignment|undefined
  if(snapCorners)for(const point of source.points){
    const at=add(point,delta)
    for(const target of targets)for(const mark of target.points){
      const gap=distance(at,mark)
      if(gap>=best)continue
      best=gap;match={delta:sub(mark,point),mark}
    }
  }
  if(match)return match
  const first=alignMoveEdge(source.edges,targets,delta,tolerance)
  if(!first)return
  const offset=add(delta,first.correction)
  const second=alignMoveEdge(source.edges,targets,offset,tolerance,first.normal)
  return second?{delta:add(offset,second.correction),guides:[first.guide,second.guide]}:
    {delta:offset,guides:[first.guide]}
}
function alignMoveEdge(edges:Line[],targets:MoveGeometry[],delta:Point,tolerance:number,previousNormal?:Point) {
  let best=tolerance, match:{correction:Point;normal:Point;guide:Line}|undefined
  for(const edge of edges){
    const direction=sub(edge.b,edge.a),length=distance(edge.a,edge.b)
    if(!length)continue
    const tangent=scale(direction,1/length),normal={x:-tangent.y,y:tangent.x}
    if(previousNormal&&Math.abs(dot(normal,previousNormal))>1e-8)continue
    const start=add(edge.a,delta)
    for(const target of targets)for(const reference of target.edges){
      const span=sub(reference.b,reference.a),width=distance(reference.a,reference.b)
      if(!width||Math.abs(dot(span,normal))/width>1e-8)continue
      const offset=sub(reference.a,start),gap=dot(offset,normal)
      if(Math.abs(gap)>=best)continue
      const first=dot(offset,tangent),second=first+dot(span,tangent)
      const from=Math.max(0,Math.min(first,second)),to=Math.min(length,Math.max(first,second))
      if(to<=from)continue
      const correction=scale(normal,gap), aligned=add(start,correction)
      best=Math.abs(gap)
      match={correction,normal,guide:line(add(aligned,scale(tangent,from)),add(aligned,scale(tangent,to)))}
    }
  }
  return match
}
export const rectangle = (a: Point, b: Point): Line[] => {
  const c = { x: b.x, y: a.y }, d = { x: a.x, y: b.y }
  return [line(a, c), line(c, b), line(b, d), line(d, a)]
}
export function rectangleCorners(items:Primitive[]): [Point,Point] | undefined {
  if(items.length!==4 || !items.every((item):item is Line=>item.kind==='line'))return
  const a=items[0].a,b=items[1].b
  if(a.x===b.x||a.y===b.y)return
  const expected=rectangle(a,b)
  if(expected.every((segment,index)=>distance(segment.a,items[index].a)===0&&distance(segment.b,items[index].b)===0))
    return [a,b]
}
export function dimensionParts(p: Extract<Primitive, { kind: 'dimension' }>): Primitive[] {
  const offset = polar(p.offset, bearing(p.a, p.b) + 90)
  const a = add(p.a, offset), b = add(p.b, offset)
  return [line(p.a, a), line(p.b, b), line(a, b),
    { kind: 'text', at: add(scale(add(a, b), .5), { x: 0, y: 2 }), angle: 0,
      size: 7, text: `${Number(distance(p.a, p.b).toFixed(3))} mm` }]
}
export function place(p: Primitive, pose: Pose): Primitive {
  switch (p.kind) {
    case 'dimension':
    case 'line': return { ...p, a: transform(p.a, pose), b: transform(p.b, pose) }
    case 'arc': return { ...p, center: transform(p.center, pose), start: p.start + pose.angle }
    case 'point': return { ...p, at: transform(p.at, pose) }
    case 'text': return { ...p, at: transform(p.at, pose), angle: p.angle + pose.angle }
  }
}
export function boundsOf(primitives: Primitive[]): Bounds | undefined {
  let bounds: Bounds | undefined
  function include(p: Point) {
    if (!bounds) { bounds = { min: { ...p }, max: { ...p } }; return }
    bounds.min.x = Math.min(bounds.min.x, p.x); bounds.min.y = Math.min(bounds.min.y, p.y)
    bounds.max.x = Math.max(bounds.max.x, p.x); bounds.max.y = Math.max(bounds.max.y, p.y)
  }
  function visit(p: Primitive) {
    switch (p.kind) {
      case 'line': include(p.a); include(p.b); break
      case 'arc':
        for (const a of [p.start, p.start + p.sweep, ...[0,90,180,270].filter(a => onArc(p,a))])
          include(arcPoint(p, a))
        break
      case 'point': include(p.at); break
      case 'text':
        for (const corner of [{x:0,y:-p.size/4},{x:Array.from(p.text).length*p.size,y:p.size}])
          for (const x of [0,corner.x]) for (const y of [-p.size/4,corner.y])
            include(transform({x,y},{...p.at,angle:p.angle}))
        break
      case 'dimension': dimensionParts(p).forEach(visit)
    }
  }
  primitives.forEach(visit)
  return bounds
}
export function trackStrokeBounds(segment:Line|Arc,width:number):Bounds {
  if(segment.kind==='line'){
    const offset=polar(width/2,bearing(segment.a,segment.b)+90)
    const x=Math.abs(offset.x),y=Math.abs(offset.y)
    return {min:{x:Math.min(segment.a.x,segment.b.x)-x,y:Math.min(segment.a.y,segment.b.y)-y},
      max:{x:Math.max(segment.a.x,segment.b.x)+x,y:Math.max(segment.a.y,segment.b.y)+y}}
  }
  const radii=[Math.max(0,segment.radius-width/2),segment.radius+width/2]
  return boundsOf(radii.map(radius=>({...segment,radius})))!
}
export function hit(p: Primitive, at: Point, tolerance: number): boolean {
  switch (p.kind) {
    case 'line': return distance(at,closestOnSegment(p,at))<=tolerance
    case 'arc': return (onArc(p,bearing(p.center,at)) && Math.abs(distance(p.center,at)-p.radius)<=tolerance)
      || [p.start,p.start+p.sweep].some(a=>distance(at,arcPoint(p,a))<=tolerance)
    case 'point': return distance(p.at,at)<=tolerance
    case 'text': {
      const local = transform(sub(at,p.at),{x:0,y:0,angle:-p.angle})
      return local.x>=-tolerance && local.x<=Array.from(p.text).length*p.size+tolerance &&
        local.y>=-p.size/4-tolerance && local.y<=p.size+tolerance
    }
    case 'dimension': return dimensionParts(p).some(part=>hit(part,at,tolerance))
  }
}
export function intersection(a: Line, b: Line): Point | undefined {
  const u=sub(a.b,a.a), v=sub(b.b,b.a), w=sub(b.a,a.a)
  const cross=(p:Point,q:Point)=>p.x*q.y-p.y*q.x
  const denominator=cross(u,v)
  if (!denominator) return
  const t=cross(w,v)/denominator, s=cross(w,u)/denominator
  if(t>=0 && t<=1 && s>=0 && s<=1) return add(a.a,scale(u,t))
}
export function arcIntersections(segment:Line, arc:Arc):Point[] {
  const length=distance(segment.a,segment.b)
  if(!length)return []
  const direction=scale(sub(segment.b,segment.a),1/length)
  const offset=sub(arc.center,segment.a)
  const along=offset.x*direction.x+offset.y*direction.y
  const across=offset.x*direction.y-offset.y*direction.x
  const squared=arc.radius**2-across**2
  if(squared<0)return []
  const span=Math.sqrt(squared)
  return (span?[along-span,along+span]:[along]).flatMap(t=>{
    if(t<0||t>length)return []
    const at=add(segment.a,scale(direction,t))
    return onArc(arc,bearing(arc.center,at))?[at]:[]
  })
}
export class View {
  x = 0
  y = 0
  zoom = 1
  screen(p: Point): Point { return { x: this.x + p.x*this.zoom, y: this.y - p.y*this.zoom } }
  world(p: Point): Point { return { x: (p.x-this.x)/this.zoom, y: (this.y-p.y)/this.zoom } }
  zoomAt(at: Point, factor: number) {
    const point=this.world(at)
    this.zoom=Math.min(100,Math.max(.005,this.zoom*factor))
    this.x=at.x-point.x*this.zoom
    this.y=at.y+point.y*this.zoom
  }
}

