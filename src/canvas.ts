import { View, add, arcPoint, bearing, boundsOf, dimensionParts, distance, polar, radians, scale, sub, trackStrokeBounds, transform,
  type Arc, type Bounds, type Line, type Point, type Pose, type Primitive } from './geometry.ts'
import { primitives, locatedPorts, type Entity, type Layer, type Project } from './model.ts'
import { checkTrack, endpointKey, jointLines, PortIndex } from './rails.ts'
type Track = Line | Arc
type TrackDrawing = { center: Track[]; rails: Track[]; gauge: number; width: number }
export type Drawing = { entity: Entity; layer: Layer; items: Primitive[]; bounds: Bounds; track?: TrackDrawing }
type DragPreview = { ids:Set<string>; items:Drawing[]; joints:Line[]; pose:Pose }

// Display only. Actual ballast dimensions depend on the product.
const schematicTrackWidth = (gauge: number) => gauge * 1.85

export function drawings(project: Project): Drawing[] {
  const layers=new Map(project.layers.map(layer=>[layer.id,layer]))
  return project.entities.flatMap(entity=>{
    const layer=layers.get(entity.layer)
    if (!layer?.visible) return []
    const items=primitives(entity), rail=entity.part?.rail
    const track=rail?trackDrawing(items,rail.gauge,rail.envelope?.width):undefined
    const bounds=track?trackBounds(track):boundsOf(items)
    return bounds ? [{entity,layer,items,bounds,track}] : []
  })
}
export const overlap=(a:Bounds,b:Bounds)=>a.min.x<=b.max.x && b.min.x<=a.max.x && a.min.y<=b.max.y && b.min.y<=a.max.y
export function trackDrawing(items: Primitive[], gauge: number, width=schematicTrackWidth(gauge)): TrackDrawing {
  const center=items.filter((item): item is Track=>item.kind==='line'||item.kind==='arc')
  const rails=center.flatMap<Track>(item=>{
    if(item.kind==='line'){
      const angle=bearing(item.a,item.b)+90
      return [-gauge/2,gauge/2].map(offset=>{
        const normal=polar(offset,angle)
        return {...item,a:add(item.a,normal),b:add(item.b,normal)}
      })
    }
    if(item.radius>gauge/2)
      return [-gauge/2,gauge/2].map(offset=>({...item,radius:item.radius+offset}))
    return [item]
  })
  return {center,rails,gauge,width}
}
export function trackBounds(track: TrackDrawing): Bounds | undefined {
  return boundsOf(track.center.flatMap(segment=>{
    const {min,max}=trackStrokeBounds(segment,track.width)
    return [{kind:'point',at:min},{kind:'point',at:max}]
  }))
}
function trace(path: CanvasPath, view: View, item: Track) {
  if(item.kind==='line') {
    const a=view.screen(item.a), b=view.screen(item.b)
    path.moveTo(a.x,a.y);path.lineTo(b.x,b.y)
  } else {
    const center=view.screen(item.center), radius=item.radius*view.zoom
    path.arc(center.x,center.y,radius,-radians(item.start),-radians(item.start+item.sweep),item.sweep>0)
  }
}
function strokeTrack(ctx: CanvasRenderingContext2D, view: View, geometry: Track[], width: number, color: string) {
  if(!geometry.length)return
  ctx.lineWidth=width;ctx.strokeStyle=color
  const path=new Path2D()
  for(const item of geometry){
    if(item.kind==='line')trace(path,view,item)
    else {
      // Start the arc on an empty path so Canvas cannot insert a tiny connecting segment.
      const arc=new Path2D()
      trace(arc,view,item)
      path.addPath(arc)
    }
  }
  ctx.stroke(path)
}
type TrackStyle = { outline: string; fill: string; rail: string }
const trackStyle: TrackStyle = {outline:'#84939c',fill:'#48545e',rail:'#e6ecef'}
const selectedTrack: TrackStyle = {outline:'#ffe086',fill:'#64604d',rail:'#fff0c7'}
const previewTrack: TrackStyle = {outline:'#78d7ff',fill:'#284f64',rail:'#c9f1ff'}
function paintBallast(ctx: CanvasRenderingContext2D,view: View,track: TrackDrawing,
  edge: boolean,style: TrackStyle,thumbnail: boolean) {
  const width=track.width*view.zoom
  if(!thumbnail && width<3)return
  const outer=Math.max(4,width)
  strokeTrack(ctx,view,track.center,edge?outer:outer-1.6,edge?style.outline:style.fill)
}
function paintSteel(ctx: CanvasRenderingContext2D,view: View,track: TrackDrawing,style: TrackStyle) {
  const detailed=track.gauge*view.zoom>=2.4
  strokeTrack(ctx,view,detailed?track.rails:track.center,detailed?1.1:1.25,style.rail)
}
export function forEachSleeper(track: TrackDrawing, visit:(a:Point,b:Point)=>void) {
  const half=track.gauge*.64
  for(const segment of track.center){
    const length=segment.kind==='line'?distance(segment.a,segment.b):Math.abs(radians(segment.sweep))*segment.radius
    const count=Math.min(96,Math.floor(length/(track.gauge*.85)))
    const angle=segment.kind==='line'?bearing(segment.a,segment.b)+90:0
    for(let i=0;i<count;i++){
      const t=(i+.5)/count
      const direction=segment.kind==='line'?angle:segment.start+segment.sweep*t
      const center=segment.kind==='line'?add(segment.a,scale(sub(segment.b,segment.a),t)):arcPoint(segment,direction)
      const offset=polar(half,direction)
      visit(sub(center,offset),add(center,offset))
    }
  }
}
function paintSleepers(ctx: CanvasRenderingContext2D,view: View,track: TrackDrawing) {
  if(track.gauge*view.zoom<7)return
  ctx.beginPath()
  forEachSleeper(track,(from,to)=>{
    const a=view.screen(from),b=view.screen(to)
    ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
  })
  ctx.lineWidth=1
  ctx.strokeStyle='#111b24a6'
  ctx.stroke()
}
export function paintTrack(ctx: CanvasRenderingContext2D,view: View,track: TrackDrawing,
  style=trackStyle,thumbnail=false) {
  ctx.save()
  ctx.lineCap='butt'
  paintBallast(ctx,view,track,true,style,thumbnail)
  paintBallast(ctx,view,track,false,style,thumbnail)
  paintSleepers(ctx,view,track)
  paintSteel(ctx,view,track,style)
  ctx.restore()
}
export function paint(ctx: CanvasRenderingContext2D, view: View, items: Primitive[], color: string) {
  ctx.strokeStyle=color; ctx.fillStyle=color
  for (const item of items) {
    ctx.beginPath()
    switch(item.kind) {
      case 'line':
      case 'arc': trace(ctx,view,item);ctx.stroke();break
      case 'point': {
        const at=view.screen(item.at); ctx.arc(at.x,at.y,2,0,2*Math.PI); ctx.fill(); break
      }
      case 'text': {
        const at=view.screen(item.at)
        if (item.size*view.zoom<3) break
        ctx.save(); ctx.translate(at.x,at.y); ctx.rotate(-radians(item.angle))
        ctx.font=`${item.size*view.zoom}px sans-serif`; ctx.fillText(item.text,0,0); ctx.restore(); break
      }
      case 'dimension': paint(ctx,view,dimensionParts(item),color)
    }
  }
}
export function fit(view: View, bounds: Bounds, width: number, height: number, padding=30) {
  if (width<=padding*2 || height<=padding*2) return
  view.zoom=Math.max(.005,Math.min(100,(width-padding*2)/Math.max(1,bounds.max.x-bounds.min.x),
    (height-padding*2)/Math.max(1,bounds.max.y-bounds.min.y)))
  view.x=width/2-(bounds.min.x+bounds.max.x)*view.zoom/2
  view.y=height/2+(bounds.min.y+bounds.max.y)*view.zoom/2
}
export class Surface {
  readonly view=new View()
  items: Drawing[]=[]
  ports: ReturnType<typeof locatedPorts>=[]
  private portIndex=new PortIndex([])
  alignmentPoints: Point[]=[]
  occupied=new Set<string>()
  selected=new Set<string>()
  preview: Primitive[]=[]
  previewRail?: { gauge:number; envelope?:{width:number} }
  guides: Line[]=[]
  mark?: Point
  connectionCandidates: Point[]=[]
  box?: Bounds
  dragPreview?: DragPreview
  grid=true
  showPorts=false
  showJoints=true
  trackCheck?: ReturnType<typeof checkTrack>
  private joints: Line[]=[]
  private connections:Project['connections']=[]
  private frame=0
  private queuedPreview?:()=>void
  private baseState:unknown[]=[]
  private baseSelection=new Set<string>()
  private initialized=false
  private readonly ctx: CanvasRenderingContext2D
  private readonly baseCtx: CanvasRenderingContext2D
  readonly canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement,base: HTMLCanvasElement) {
    this.canvas=canvas
    this.ctx=canvas.getContext('2d')!
    this.baseCtx=base.getContext('2d',{alpha:false})!
    const reset=()=>this.request()
    new ResizeObserver(reset).observe(canvas)
    window.addEventListener('resize',reset)
    this.request()
  }
  update(project: Project) {
    this.items=drawings(project)
    this.ports=this.items.flatMap(item=>locatedPorts(item.entity))
    this.portIndex=new PortIndex(this.ports)
    this.connections=project.connections
    this.joints=jointLines(this.connections,this.ports)
    this.alignmentPoints= [
      ...this.ports.map(port=>port.at),
      ...this.items.flatMap(({entity,items,track})=>{
        if(track)return []
        const points=items.flatMap<Point>(item=>{
          if(item.kind==='line'||item.kind==='dimension')return [item.a,item.b]
          if(item.kind==='point'||item.kind==='text')return [item.at]
          return [item.center]
        })
        return entity.part?[entity.pose,...points]:points
      }),
    ]
    this.occupied=new Set(project.connections.flatMap(c=>[endpointKey(c.a),endpointKey(c.b)]))
    this.request()
  }
  portsNear(at:Point,radius:number) { return this.portIndex.near(at,radius) }
  beginDrag(ids:Set<string>) {
    this.dragPreview={
      ids,items:this.items.filter(item=>ids.has(item.entity.id)),
      joints:jointLines(this.connections,this.ports.filter(port=>ids.has(port.entity))),
      pose:{x:0,y:0,angle:0},
    }
  }
  request() {
    if(this.frame)return
    this.frame=requestAnimationFrame(()=>{
      const update=this.queuedPreview
      this.queuedPreview=undefined
      try{update?.()}finally{this.frame=0}
      this.draw()
    })
  }
  requestPreview(update:()=>void) {
    this.queuedPreview=update
    this.request()
  }
  clearQueuedPreview() { this.queuedPreview=undefined }
  private draw() {
    const {canvas,ctx,view}=this
    const w=canvas.clientWidth, h=canvas.clientHeight, dpr=devicePixelRatio||1
    if(!this.initialized && w>0 && h>0){
      view.x=w/2;view.y=h/2;this.initialized=true
    }
    const width=Math.round(w*dpr), height=Math.round(h*dpr)
    if(canvas.width!==width||canvas.height!==height) {canvas.width=width;canvas.height=height}
    const state=[this.items,this.trackCheck,this.dragPreview?.ids,view.x,view.y,view.zoom,w,h,dpr,
      this.grid,this.showJoints,this.showPorts]
    const changedSelection=this.selected.size!==this.baseSelection.size||
      [...this.selected].some(id=>!this.baseSelection.has(id))
    if(changedSelection||state.some((value,index)=>value!==this.baseState[index])){
      const base=this.baseCtx.canvas
      if(base.width!==width||base.height!==height){base.width=width;base.height=height}
      this.baseCtx.setTransform(dpr,0,0,dpr,0,0)
      this.drawBase(w,h)
      this.baseState=state
      this.baseSelection=new Set(this.selected)
    }
    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,w,h)
    this.drawOverlay(w,h)
  }
  private paintDrawings(ctx:CanvasRenderingContext2D,view:View,items:Drawing[],visible:Bounds,excluded?:Set<string>,moving=false) {
    const tracks: {track: TrackDrawing; style: TrackStyle}[]=[]
    for(const item of items)if(!excluded?.has(item.entity.id)&&overlap(item.bounds,visible)) {
      const selected=moving||this.selected.has(item.entity.id)
      if(item.track){
        const style=selected?selectedTrack:{...trackStyle,outline:item.layer.color}
        tracks.push({track:item.track,style})
      } else {
        ctx.lineWidth=selected?2:1
        paint(ctx,view,item.items,selected?'#ffe086':item.layer.color)
      }
    }
    for(const {track,style} of tracks)paintBallast(ctx,view,track,true,style,false)
    for(const {track,style} of tracks)paintBallast(ctx,view,track,false,style,false)
    for(const {track} of tracks)paintSleepers(ctx,view,track)
    for(const {track,style} of tracks)paintSteel(ctx,view,track,style)
  }
  private drawBase(w:number,h:number) {
    const {baseCtx:ctx,view}=this
    const excluded=this.dragPreview?.ids
    ctx.fillStyle='#121c24';ctx.fillRect(0,0,w,h)
    const visible={min:view.world({x:-6,y:h+6}),max:view.world({x:w+6,y:-6})}
    if (this.grid) {
      let step=10
      while (step*view.zoom<18) step*=5
      const pitch=step*view.zoom
      ctx.strokeStyle='#243440';ctx.beginPath()
      for(let x=((view.x%pitch)+pitch)%pitch;x<w;x+=pitch){ctx.moveTo(x,0);ctx.lineTo(x,h)}
      for(let y=((view.y%pitch)+pitch)%pitch;y<h;y+=pitch){ctx.moveTo(0,y);ctx.lineTo(w,y)}
      ctx.stroke()
    }
    ctx.strokeStyle='#425565';ctx.beginPath()
    ctx.moveTo(0,view.y);ctx.lineTo(w,view.y);ctx.moveTo(view.x,0);ctx.lineTo(view.x,h);ctx.stroke()
    this.paintDrawings(ctx,view,this.items,visible,excluded)
    if(this.showJoints){
      const baseJoints=excluded?jointLines(this.connections,this.ports.filter(port=>!excluded.has(port.entity))):this.joints
      const joints=baseJoints.filter(joint=>overlap({
        min:{x:Math.min(joint.a.x,joint.b.x),y:Math.min(joint.a.y,joint.b.y)},
        max:{x:Math.max(joint.a.x,joint.b.x),y:Math.max(joint.a.y,joint.b.y)},
      },visible))
      strokeTrack(ctx,view,joints,1.4,'#182027')
    }
    ctx.lineWidth=1
    if(this.trackCheck){
      const inView=(p:Point)=>p.x>=-12&&p.x<=w+12&&p.y>=-12&&p.y<=h+12
      ctx.strokeStyle='#e8bb80b0'
      ctx.beginPath()
      for(const port of this.trackCheck.open){
        if(excluded?.has(port.entity))continue
        const p=view.screen(port.at)
        if(!inView(p))continue
        ctx.moveTo(p.x+3,p.y);ctx.arc(p.x,p.y,3,0,Math.PI*2)
      }
      ctx.stroke()
      ctx.strokeStyle='#79c7cf'
      ctx.beginPath()
      for(const {a,b} of this.trackCheck.closures){
        if(excluded?.has(a.entity)||excluded?.has(b.entity))continue
        const p=view.screen(scale(add(a.at,b.at),.5))
        if(!inView(p))continue
        ctx.moveTo(p.x,p.y-4);ctx.lineTo(p.x,p.y+4)
        ctx.moveTo(p.x-4,p.y);ctx.lineTo(p.x+4,p.y)
      }
      ctx.stroke()
      ctx.strokeStyle='#ffc46c'
      for(const {a,b} of this.trackCheck.near){
        if(excluded?.has(a.entity)||excluded?.has(b.entity))continue
        const p=view.screen(a.at),q=view.screen(b.at)
        if(!inView(p)&&!inView(q))continue
        const x=(p.x+q.x)/2,y=(p.y+q.y)/2
        ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y)
        ctx.moveTo(x,y-15);ctx.lineTo(x+5,y-6);ctx.lineTo(x-5,y-6);ctx.closePath();ctx.stroke()
      }
    } else if (this.showPorts) for(const port of this.ports) {
      if(excluded?.has(port.entity))continue
      if(this.occupied.has(endpointKey({entity:port.entity,port:port.id}))) continue
      const at=view.screen(port.at)
      if(at.x<0||at.y<0||at.x>w||at.y>h) continue
      ctx.strokeStyle='#ff9c7e';ctx.strokeRect(at.x-3,at.y-3,6,6)
    }
  }
  private drawOverlay(w:number,h:number) {
    const {ctx,view}=this
    if(this.dragPreview){
      const {items,pose,joints}=this.dragPreview
      const translated=new View()
      translated.zoom=view.zoom
      translated.x=view.x+pose.x*view.zoom;translated.y=view.y-pose.y*view.zoom
      const inverse={x:0,y:0,angle:-pose.angle}
      const corners=[{x:-6,y:-6},{x:w+6,y:-6},{x:w+6,y:h+6},{x:-6,y:h+6}]
        .map(at=>transform(translated.world(at),inverse))
      const visible={min:{x:Math.min(...corners.map(p=>p.x)),y:Math.min(...corners.map(p=>p.y))},
        max:{x:Math.max(...corners.map(p=>p.x)),y:Math.max(...corners.map(p=>p.y))}}
      ctx.save()
      ctx.translate(translated.x,translated.y)
      ctx.rotate(-radians(pose.angle))
      ctx.translate(-translated.x,-translated.y)
      this.paintDrawings(ctx,translated,items,visible,undefined,true)
      if(this.showJoints)strokeTrack(ctx,translated,joints,1.4,'#182027')
      ctx.restore()
    }
    ctx.lineWidth=1
    if(this.previewRail) paintTrack(ctx,view,trackDrawing(this.preview,this.previewRail.gauge,this.previewRail.envelope?.width),previewTrack)
    else {
      ctx.setLineDash([5,3]);paint(ctx,view,this.preview,'#78d7ff');ctx.setLineDash([])
    }
    if(this.guides.length){
      ctx.setLineDash([6,4])
      paint(ctx,view,this.guides,'#58d8c0')
      ctx.setLineDash([])
      for(const guide of this.guides){
        const p=view.screen(guide.a)
        ctx.fillStyle='#58d8c0';ctx.fillRect(p.x-2,p.y-2,4,4)
      }
    }
    ctx.strokeStyle='#78d7ff'
    for(const candidate of this.connectionCandidates){
      const p=view.screen(candidate)
      ctx.strokeRect(p.x-3,p.y-3,6,6)
    }
    if (this.mark) {
      const p=view.screen(this.mark);ctx.strokeStyle='#78d7ff';ctx.strokeRect(p.x-5,p.y-5,10,10)
    }
    if (this.box) {
      const a=view.screen(this.box.min), b=view.screen(this.box.max)
      ctx.strokeStyle='#78d7ff';ctx.strokeRect(a.x,b.y,b.x-a.x,a.y-b.y)
    }
  }
}

