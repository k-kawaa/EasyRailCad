import { add, alignMove, alignmentGuides, angleError, arcIntersections, arcPoint, bearing, boundsOf, closestOnSegment, distance, hit, intersection, line, moveGeometry, place, polar, rectangle,
  rectangleCorners, scale, sub, transform, wrap,
  type Bounds, type MoveGeometry, type Point, type Pose, type Primitive } from './geometry.ts'
import { Surface, fit, overlap, type Drawing } from './canvas.ts'
import { History, emptyProject, locatedPorts, origin, primitives, uid, type Entity, type LocatedPort, type Part, type Project, type RailElevation } from './model.ts'
import { checkTrack, compatible, connectedPartIds, connectPlacement, errors, mate, placePortAt, portKey, retainedConnections,
  positionTolerance, snapMovedPorts, snapReleasePixels, snapTargets, type MoveSnap } from './rails.ts'
import { parseProject } from './validation.ts'
import { jsonDownload, read, selectJson, write } from './storage.ts'
import { button, choices, decorateButton, dialog, element, field, input, numeric } from './ui.ts'
import { PartLibrary } from './library.ts'
import { exportDialog, partsDialog } from './export-ui.ts'
import { closedShapeArea, draftProperties, entityDraft, newDraft } from './draft-properties.ts'
import { assignPierSequence, editElevation, elevationDescription, showElevationCheck } from './elevation-ui.ts'

const canvas=document.querySelector<HTMLCanvasElement>('#drawing')!
const toolbar=document.querySelector<HTMLElement>('#toolbar')!
const properties=document.querySelector<HTMLElement>('#properties')!
const libraryPanel=document.querySelector<HTMLElement>('#library')!
const status=document.querySelector<HTMLOutputElement>('#status')!
const trackCheckStatus=document.querySelector<HTMLOutputElement>('#track-check')!
const coords=document.querySelector<HTMLOutputElement>('#coords')!
const surface=new Surface(canvas,document.querySelector<HTMLCanvasElement>('#drawing-base')!)
const supportLabelPreference='easyrailcad.supportLabelMode'
try {
  if(localStorage.getItem(supportLabelPreference)==='mm')surface.setSupportLabelMode('mm')
} catch { /* The default remains available if browser storage is blocked. */ }
const drawingTools=[['select','選択'],['point','点'],['line','線分'],['polyline','ポリライン'],['rect','長方形'],
  ['circle','円'],['arc','円弧'],['text','文字'],['dimension','寸法線']] as const
const tools=[...drawingTools,['measure','距離測定'],['measureAngle','角度測定']] as const
type Tool=typeof tools[number][0]
type Workspace='rail'|'draw'
let workspace:Workspace='rail', drawingLayer='room'
let tool:Tool='select', history=new History(), saved=history.project, layerId='room'
let points:Point[]=[], cursor:Point={x:0,y:0}, part:Part|undefined, portIndex=0
let measured:Point[]=[]
let measureRightAngle=false, measureNormal:Point|undefined
const measuring=()=>tool==='measure'||tool==='measureAngle'
let heldTarget:string|undefined, manualTarget:string|undefined
let ready=false, saveQueue=Promise.resolve(), clipboard:Entity[]=[]
type Move = { ids:Set<string>; ports:LocatedPort[]; held?:MoveSnap;
  alignment?:{bounds:Bounds; source:MoveGeometry; targets:Map<Drawing,MoveGeometry>}|null }
let moving:(Move & {geometry:Primitive[];anchor?:Point})|undefined
let pointerDrag:(Move & {anchor:Point;blocked?:string})|undefined
const pointers=new Map<number,Point>()
let gesture=false
let draftFields:ReturnType<typeof draftProperties>|undefined
const selected=surface.selected
const snapOptions={grid:true,end:true,mid:true,center:true,cross:true,port:true,onGeometry:true}
let snapOn=true, ortho=false, alignParts=false, trackCheckOn=false
const report=(message:string)=>{if(status.value!==message)status.value=message}
const problem=(error:unknown)=>report(error instanceof Error?error.message:String(error))
const project=()=>history.project
const selection=()=>project().entities.filter(e=>selected.has(e.id))
const layer=()=>project().layers.find(l=>l.id===layerId)!
const editable=(entity:Entity)=>project().layers.some(l=>l.id===entity.layer&&l.visible&&!l.locked)
const dirty=()=>saved!==project()

function recovery() {
  if (!ready) return
  const value=dirty()?project():undefined
  saveQueue=saveQueue.then(()=>write('recovery',value)).catch(error=>report(`復旧データの保存に失敗しました。${String(error)}`))
}
function sync() {
  if(moving)cancel()
  if(pointerDrag){
    clearPointerDrag()
    gesture=true
  }
  const ids=new Set(project().entities.filter(editable).map(e=>e.id))
  for(const id of selected) if(!ids.has(id)) selected.delete(id)
  if(!project().layers.some(l=>l.id===layerId)) layerId=project().layers[0].id
  surface.update(project());updateTrackCheck();renderProperties();recovery()
}
function updateTrackCheck() {
  trackCheckStatus.hidden=!trackCheckOn
  const result=trackCheckOn?checkTrack(surface.ports,project().connections,project().entities):undefined
  surface.trackCheck=result
  if(result){
    const summary=surface.ports.length?
      `線路チェック · 未接続 ${result.open.length}端${result.near.length?` · 要確認 ${result.near.length}箇所`:''}`:
      '線路チェック · 表示中のレールなし'
    const largest=result.closures.reduce<typeof result.closures[number]|undefined>(
      (max,closure)=>!max||closure.distance>max.distance?closure:max,undefined)
    const residual=largest?` · 閉路残差 ${result.closures.length>1?`${result.closures.length}箇所（最大） `:''}${largest.distance.toFixed(3)} mm / ${largest.angle.toFixed(3)}°`:''
    if(trackCheckStatus.value!==summary+residual)trackCheckStatus.value=summary+residual
    trackCheckStatus.classList.toggle('has-near',result.near.length>0)
  } else trackCheckStatus.value=''
  surface.request()
}
function commit(next:Project) {
  history.commit({...next,connections:retainedConnections(next)});sync()
}
function cancel() {
  surface.clearQueuedPreview()
  points=[];measured=[];measureNormal=undefined;part=undefined;surface.preview=[];surface.mark=undefined;surface.box=undefined
  moving=undefined
  clearPointerDrag()
  if(pointers.size)gesture=true
  library.clearSelection()
  surface.previewRail=undefined
  surface.guides=[]
  surface.connectionCandidates=[]
  heldTarget=undefined;manualTarget=undefined
  reverseButton.disabled=true
  tool='select';toolSelect.value=tool;updateWorkspaceControls();surface.request();report('選択')
}
function choosePart(value:Part,preferredLayer?:string) {
  cancel();setWorkspace(value.rail?'rail':'draw');part=value;portIndex=0
  reverseButton.disabled=!value.rail
  surface.previewRail=value.rail?value:undefined
  if(matchMedia('(max-width:850px)').matches){
    libraryPanel.hidden=true
    libraryToggle.setAttribute('aria-pressed','false')
  }
  if(value.rail && project().layers.some(l=>l.id==='rail')) layerId='rail'
  if(preferredLayer&&project().layers.some(l=>l.id===preferredLayer&&l.visible&&!l.locked))layerId=preferredLayer
  updateWorkspaceControls()
  report(`${value.name} を配置。Enterで確定、Escで中止`)
  renderProperties();preview(cursor)
}
function setWorkspace(next:Workspace) {
  if(workspace===next)return
  if(workspace==='draw')drawingLayer=layerId
  workspace=next
  if(workspace==='draw'){
    const target=project().layers.find(l=>l.id===drawingLayer&&l.id!=='rail'&&l.visible&&!l.locked)
    const available=target??project().layers.find(l=>l.id!=='rail'&&l.visible&&!l.locked)
    if(available)layerId=available.id
  }
  updateWorkspaceControls()
}
function addEntity(geometry:Primitive[],pose=origin,definition?:Part,preferred?:string) {
  if(layer().locked||!layer().visible) throw new Error('表示されているロック解除済みレイヤーを選択してください')
  const entity:Entity={id:uid(),layer:layerId,pose,geometry,part:definition?structuredClone(definition):undefined}
  const height=definition?.rail&&preferred?surface.ports.find(port=>portKey(port)===preferred)?.height:undefined
  if(height)entity.elevation={start:height,end:height}
  const ports=locatedPorts(entity)
  const links=connectPlacement(ports,surface.ports,surface.occupied,
    preferred&&ports[portIndex]?{source:ports[portIndex].id,target:preferred}:undefined)
  selected.clear();selected.add(entity.id)
  commit({...project(),entities:[...project().entities,entity],connections:[...project().connections,...links]})
}
function snap(at:Point,excluded?:ReadonlySet<string>) {
  surface.mark=undefined
  const measurement=measuring()
  const anchor=moving?.anchor??points.at(-1)
  if(anchor && ortho && !part && !measurement) {
    return Math.abs(at.x-anchor.x)>Math.abs(at.y-anchor.y)?{x:at.x,y:anchor.y}:{x:anchor.x,y:at.y}
  }
  if(!snapOn) return at
  const radius=9/surface.view.zoom
  const area={min:{x:at.x-radius,y:at.y-radius},max:{x:at.x+radius,y:at.y+radius}}
  const candidates:Point[]=[], lines:Extract<Primitive,{kind:'line'}>[]=[]
  const projections:Point[]=[]
  if(snapOptions.grid&&!measurement) candidates.push({x:Math.round(at.x/10)*10,y:Math.round(at.y/10)*10})
  if(snapOptions.port)for(const port of surface.portsNear(at,radius))
    if(!excluded?.has(port.entity))candidates.push(port.at)
  for(const drawing of surface.items) if(!excluded?.has(drawing.entity.id)&&overlap(area,drawing.bounds)) for(const item of drawing.items) {
    if(measurement&&snapOptions.onGeometry&&(item.kind==='line'||item.kind==='arc'))
      projections.push(closestOnSegment(item,at))
    if(item.kind==='line') {
      if(snapOptions.end) candidates.push(item.a,item.b)
      if(snapOptions.mid) candidates.push(scale(add(item.a,item.b),.5))
      if(snapOptions.cross && hit(item,at,radius)) lines.push(item)
    }
    if(item.kind==='arc') {
      if(snapOptions.end) candidates.push(arcPoint(item,item.start),arcPoint(item,item.start+item.sweep))
      if(snapOptions.mid) candidates.push(arcPoint(item,item.start+item.sweep/2))
      if(snapOptions.center) candidates.push(item.center)
    }
    if(item.kind==='point' && snapOptions.end) candidates.push(item.at)
  }
  for(let i=0;i<lines.length;i++) for(let j=i+1;j<lines.length;j++){
    const p=intersection(lines[i],lines[j]);if(p)candidates.push(p)
  }
  let nearest=radius
  for(const p of candidates) {
    const d=distance(p,at)
    if(d<nearest){nearest=d;surface.mark=p}
  }
  if(!surface.mark)for(const p of projections){
    const d=distance(p,at)
    if(d<nearest){nearest=d;surface.mark=p}
  }
  return surface.mark??at
}
function freePose(at:Point):Pose {
  const ports=part?.rail?.ports
  if(!ports)return {...at,angle:0}
  const local=ports[portIndex]
  return placePortAt(at,local,wrap(ports[0].angle-local.angle))
}
function placement(at:Point) {
  surface.guides=[]
  surface.connectionCandidates=[]
  const local=part?.rail?.ports[portIndex]
  if(local && part?.rail && snapOn && snapOptions.port) {
    const zoom=surface.view.zoom, gapRadius=snapReleasePixels/zoom
    const candidates=snapTargets(surface.portsNear(at,gapRadius),surface.occupied,local,part.rail.gauge,at,zoom,
      heldTarget,manualTarget)
    if(manualTarget && !candidates.some(p=>portKey(p)===manualTarget))manualTarget=undefined
    const target=candidates[0]
    if(target) {
      heldTarget=portKey(target)
      const pose=mate(target,local)
      surface.mark=target.at
      surface.connectionCandidates=candidates.slice(1).map(p=>p.at)
      const placed=locatedPorts({id:'',geometry:[],layer:layerId,pose,part,elevation:{start:target.height,end:target.height}})
      let gap:ReturnType<typeof errors>|undefined
      for(const p of placed)if(p.id!==local.id)for(const q of surface.portsNear(p.at,gapRadius)){
        if(q===target||Math.abs(p.height-q.height)>positionTolerance||!compatible(p,q)||surface.occupied.has(portKey(q)))continue
        const error=errors(p,q)
        if(error.distance<=gapRadius && (!gap||error.distance<gap.distance))gap=error
      }
      const label=`接続 ${local.id} → ${target.id} · 回転 ${Number(pose.angle.toFixed(2))}°${candidates.length>1?` · 接続先候補 ${candidates.length}件`:''}`
      report(gap?`${label} · 次端の残差 ${gap.distance.toFixed(4)} mm / ${gap.angle.toFixed(4)}°`:label)
      return pose
    }
  }
  const snapped=snap(at)
  heldTarget=undefined;manualTarget=undefined
  if(alignParts){
    const {view}=surface
    const guides=alignmentGuides(at,surface.alignmentPoints,view.zoom,{
      min:view.world({x:0,y:canvas.clientHeight}),max:view.world({x:canvas.clientWidth,y:0}),
    })
    if(guides.length){
      const aligned={...snapped}
      for(const guide of guides)aligned[guide.axis]=guide.reference[guide.axis]
      surface.guides=guides.map(guide=>line(guide.reference,aligned))
      surface.mark=aligned
      const description=guides.map(({axis,reference})=>axis==='x'?
        `Xを整列 · 縦間隔 ${Math.abs(aligned.y-reference.y).toFixed(2)} mm`:
        `Yを整列 · 横間隔 ${Math.abs(aligned.x-reference.x).toFixed(2)} mm`).join(' / ')
      report(description)
      return freePose(aligned)
    }
  }
  if(part) report(`${part.name} · 自由配置${local?' / 接続元 '+local.id:''}`)
  return freePose(snapped)
}
function shape(kind:Tool,a:Point,b:Point):Primitive[] {
  if(kind==='line'||kind==='polyline') return [line(a,b)]
  if(kind==='rect'&&a.x!==b.x&&a.y!==b.y) return rectangle(a,b)
  if(kind==='circle' && distance(a,b)>0) return [{kind:'arc',center:a,radius:distance(a,b),start:0,sweep:360}]
  if(kind==='dimension') return [{kind:'dimension',a,b,offset:15}]
  return []
}
function draftArc(center:Point,start:Point,end:Point):Primitive[] {
  const angle=bearing(center,start),sweep=angleError(bearing(center,end)-angle),radius=distance(center,start)
  return sweep&&radius?[{kind:'arc',center,radius,start:angle,sweep}]:[]
}
function normalAtMeasurementStart(start:Point,pointer:Point) {
  if(!snapOn||!surface.mark)return
  let nearest=Infinity, normal:Point|undefined
  const area={min:{x:start.x-positionTolerance,y:start.y-positionTolerance},
    max:{x:start.x+positionTolerance,y:start.y+positionTolerance}}
  for(const drawing of surface.items)if(overlap(drawing.bounds,area))for(const segment of drawing.items){
    if(segment.kind!=='line'&&segment.kind!=='arc')continue
    if(distance(start,closestOnSegment(segment,start))>positionTolerance)continue
    if(segment.kind==='line'&&!distance(segment.a,segment.b))continue
    const gap=distance(pointer,closestOnSegment(segment,pointer))
    if(gap>=nearest)continue
    nearest=gap
    normal=polar(1,segment.kind==='line'?bearing(segment.a,segment.b)+90:bearing(segment.center,start))
  }
  return normal
}
function measurementPoint(at:Point):Point {
  const start=points[0]
  if(tool!=='measure'||!start||!(measureRightAngle||ortho))return snap(at)
  const offset=sub(at,start)
  const direction=(measureRightAngle?measureNormal:undefined)??
    (Math.abs(offset.x)>=Math.abs(offset.y)?{x:1,y:0}:{x:0,y:1})
  const projected=add(start,scale(direction,offset.x*direction.x+offset.y*direction.y))
  surface.mark=undefined
  if(!snapOn)return projected
  const radius=9/surface.view.zoom
  const area={min:{x:projected.x-radius,y:projected.y-radius},max:{x:projected.x+radius,y:projected.y+radius}}
  const reach=scale(direction,radius), probe=line(sub(projected,reach),add(projected,reach))
  let nearest=radius
  const consider=(point:Point)=>{
    const gap=distance(point,projected)
    if(gap<nearest){nearest=gap;surface.mark=point}
  }
  const considerOnProbe=(point:Point)=>{
    if(distance(point,closestOnSegment(probe,point))<=positionTolerance)consider(point)
  }
  if(snapOptions.port)for(const port of surface.portsNear(projected,radius))considerOnProbe(port.at)
  for(const drawing of surface.items)if(overlap(drawing.bounds,area))for(const segment of drawing.items){
    if(segment.kind==='point'&&snapOptions.end)considerOnProbe(segment.at)
    if(segment.kind==='line'&&snapOptions.onGeometry){
      const point=intersection(probe,segment)
      if(point)consider(point)
      else if(distance(projected,closestOnSegment(segment,projected))<=positionTolerance)consider(projected)
    } else if(segment.kind==='arc'&&snapOptions.onGeometry)arcIntersections(probe,segment).forEach(consider)
  }
  return surface.mark??projected
}
function measurementPreview(at:Point) {
  const pointer=measurementPoint(at)
  const sample=measured.length?measured:points.length?[...points,pointer]:[]
  const [a,b,c]=sample
  const geometry:Primitive[]=sample.map(at=>({kind:'point',at}))
  if(a&&b)geometry.push(line(a,b))
  if(c){
    geometry.push(line(b,c))
    const start=bearing(b,a), sweep=angleError(bearing(b,c)-start)
    const radius=Math.min(distance(b,a)*.65,distance(b,c)*.65,34/surface.view.zoom)
    if(radius&&sweep)geometry.push({kind:'arc',center:b,radius,start,sweep})
    if(radius)report(`角度 ${Math.abs(sweep).toFixed(3)}°`)
  } else if(a&&b&&tool==='measure'){
    const length=distance(a,b)
    if(length||measured.length){
      const angle=length?`${bearing(a,b).toFixed(3)}°`:'—'
      report(`距離 ${length.toFixed(3)} mm · ΔX ${(b.x-a.x).toFixed(3)} mm · ΔY ${(b.y-a.y).toFixed(3)} mm · 水平から ${angle}`)
    }
  }
  surface.preview=geometry
}
function finishMeasurement(sample:Point[]) {
  if(tool==='measureAngle'&&(!distance(sample[0],sample[1])||!distance(sample[1],sample[2])))
    throw new Error('角の頂点と異なる位置を指定してください')
  measured=sample;points=[];preview(cursor)
}
function preview(at:Point) {
  surface.clearQueuedPreview()
  if(part) {
    const pose=placement(at)
    surface.preview=part.geometry.map(p=>place(p,pose))
  }
  else if(pointerDrag && surface.dragPreview){
    surface.dragPreview.pose=movePose(pointerDrag,pointerDrag.anchor,at)
  }
  else if(moving?.anchor){
    const pose=movePose(moving,moving.anchor,at,true)
    surface.preview=moving.geometry.map(p=>place(p,pose))
  }
  else if(measuring())measurementPreview(at)
  else if(workspace==='draw'&&tool==='arc'){
    const p=snap(at),[center,start]=points
    surface.preview=start?draftArc(center,start,p):center?[line(center,p)]:[]
    if(start)report('円弧の終点方向を指定してください')
  }
  else if(tool!=='select') {
    const b=snap(at), a=points.at(-1)
    surface.preview=a?[...points.slice(1).map((p,i)=>line(points[i],p)),...shape(tool,a,b)]:[]
    if(workspace==='draw'&&a){
      if(tool==='rect')report(`反対の角を指定 · 幅 ${Math.abs(b.x-a.x).toFixed(2)} × 奥行 ${Math.abs(b.y-a.y).toFixed(2)} mm`)
      if(tool==='circle')report(`円周上の点を指定 · 半径 ${distance(a,b).toFixed(2)} mm`)
      if(tool==='line')report(`終点を指定 · 長さ ${distance(a,b).toFixed(2)} mm`)
    }
  }
  const coordinates=`X ${at.x.toFixed(2)}   Y ${at.y.toFixed(2)} mm · ${(surface.view.zoom*100).toFixed(0)}% · ${selected.size} 選択`
  if(coords.value!==coordinates)coords.value=coordinates
  surface.request()
}
function drawingAt(at:Point) {
  let match=surface.items.findLast(item=>{
    if(item.layer.locked)return false
    const bridge=item.track?.bridge
    if(bridge&&overlap(item.bounds,{min:at,max:at})&&hit(bridge.deck,at,bridge.width/2))return true
    return item.items.some(p=>hit(p,at,Math.max(6/surface.view.zoom,(item.track?.width??0)/2)))
  })
  if(!match&&workspace==='draw'){
    let smallest=Infinity
    for(const item of surface.items){
      if(item.layer.locked||!overlap(item.bounds,{min:at,max:at}))continue
      const area=closedShapeArea(item.entity,at)
      if(area!==undefined&&area<=smallest){smallest=area;match=item}
    }
  }
  return match
}
function selectAt(at:Point,extend:boolean) {
  const match=drawingAt(at)
  const ids=match?.entity.group ? project().entities.filter(e=>e.group===match.entity.group && editable(e)).map(e=>e.id)
    : match ? [match.entity.id]:[]
  const remove=extend && ids.every(id=>selected.has(id))
  if(!extend) selected.clear()
  for(const id of ids) if(remove) selected.delete(id); else selected.add(id)
  if(workspace==='draw'&&match)showDraftPanel()
  renderProperties();preview(at)
}
function moveTargets(selection:ReadonlySet<string>) {
  const current=project()
  const ids=connectedPartIds(selection,current.connections)
  const blocked=current.entities.find(entity=>ids.has(entity.id)&&!editable(entity))
  const label=blocked?current.layers.find(layer=>layer.id===blocked.layer)?.name:undefined
  return {ids,blocked:blocked?`接続先の「${label??'レイヤー'}」を表示してロックを解除すると移動できます`:undefined}
}
function movePorts(ids:ReadonlySet<string>) {
  return surface.ports.filter(port=>ids.has(port.entity)&&!surface.occupied.has(portKey(port)))
}
function moveAlignment(move:Move,delta:Point) {
  if(move.alignment===undefined){
    const items=surface.items.filter(item=>!item.track&&move.ids.has(item.entity.id)).flatMap(item=>item.items)
    const bounds=boundsOf(items)
    move.alignment=bounds?{bounds,source:moveGeometry(items),targets:new Map()}:null
  }
  if(!move.alignment)return
  const {bounds,source,targets}=move.alignment
  if(!source.points.length&&!source.edges.length)return
  const tolerance=8/surface.view.zoom
  const area={min:add(add(bounds.min,delta),{x:-tolerance,y:-tolerance}),
    max:add(add(bounds.max,delta),{x:tolerance,y:tolerance})}
  const nearby:MoveGeometry[]=[]
  for(const drawing of surface.items){
    if(move.ids.has(drawing.entity.id)||!overlap(area,drawing.bounds))continue
    let geometry=targets.get(drawing)
    if(!geometry){geometry=moveGeometry(drawing.items);targets.set(drawing,geometry)}
    nearby.push(geometry)
  }
  return alignMove(source,nearby,delta,tolerance,snapOptions.end)
}
function movePose(move:Move,anchor:Point,at:Point,byClick=false):Pose {
  surface.mark=undefined
  surface.guides=[]
  const delta=sub(at,anchor)
  move.held=snapOn&&snapOptions.port&&!(byClick&&ortho)?
    snapMovedPorts(move.ports,(point,radius)=>surface.portsNear(point,radius),surface.occupied,
      move.ids,delta,surface.view.zoom,move.held):undefined
  if(move.held){
    const {source,target,pose}=move.held
    surface.mark=target.at
    report(`移動して接続 ${source.id} → ${target.id} · 回転 ${Number(pose.angle.toFixed(2))}°`)
    return pose
  }
  if(snapOn&&!(byClick&&ortho)){
    const aligned=moveAlignment(move,delta)
    if(aligned){
      surface.mark=aligned.mark
      surface.guides=aligned.guides??[]
      report(aligned.mark?'端点を合わせて移動':'辺を揃えて移動')
      return {...aligned.delta,angle:0}
    }
  }
  if(byClick){
    const offset=sub(snap(at,move.ids),anchor)
    report(`移動先を指定 · ΔX ${offset.x.toFixed(2)} / ΔY ${offset.y.toFixed(2)} mm`)
    return {...offset,angle:0}
  }
  report(move.ids.size>selected.size?`接続先も含めて ${move.ids.size} 点を移動中`:'移動中')
  return {...delta,angle:0}
}
function commitMove(move:Move,pose:Pose) {
  const {ids,blocked}=moveTargets(move.ids)
  if(blocked){report(blocked);return}
  const changed=!!(pose.x||pose.y||pose.angle)
  if(!changed&&!move.held)return
  const current=project()
  const entities=current.entities.map(e=>ids.has(e.id)?
    {...e,pose:{...transform(e.pose,pose),angle:e.pose.angle+pose.angle}}:e)
  const ports=entities.filter(e=>ids.has(e.id)).flatMap(locatedPorts)
    .filter(port=>!surface.occupied.has(portKey(port)))
  const targets=new Set<LocatedPort>()
  for(const port of ports)for(const target of surface.portsNear(port.at,positionTolerance))
    if(!ids.has(target.entity))targets.add(target)
  const preferred=move.held
  const links=connectPlacement(ports,[...targets],surface.occupied,preferred&&{
    source:preferred.source.id,sourceEntity:preferred.source.entity,target:portKey(preferred.target),
  })
  if(changed||links.length)commit({...current,entities,connections:[...current.connections,...links]})
  report(links.length?`移動して ${links.length} 箇所を接続しました`:'移動しました')
}
function finishDrawing(geometry:Primitive[],pose=origin) {
  addEntity(geometry,pose)
  if(workspace==='draw'){cancel();renderProperties()}
  points=[];preview(cursor)
}
function finishPolyline() {
  if(points.length<2) throw new Error('2点以上を指定してください')
  finishDrawing(points.slice(1).map((p,i)=>line(points[i],p)))
}
function startMove() {
  const items=selection()
  if(!items.length){report('移動する図形を選択してください');return}
  const {ids,blocked}=moveTargets(selected)
  if(blocked){report(blocked);return}
  cancel()
  moving={ids,ports:movePorts(ids),geometry:project().entities.filter(e=>ids.has(e.id)).flatMap(primitives)}
  updateWorkspaceControls()
  report('移動の基準点を指定してください')
}
function acceptMove(at:Point) {
  if(!moving)return
  if(!moving.anchor){moving.anchor=snap(at);preview(at);return}
  const move=moving, pose=movePose(move,moving.anchor,at,true)
  cancel()
  commitMove(move,pose)
}
function accept(at:Point,extend=false) {
  if(part){
    const pose=placement(at)
    addEntity([],pose,part,heldTarget)
    heldTarget=undefined;manualTarget=undefined
    preview(at)
    return
  }
  if(moving){acceptMove(at);return}
  if(tool==='select'){selectAt(at,extend);return}
  if(measuring()){
    const p=measurementPoint(at)
    measured=[]
    if(tool==='measureAngle'&&points.length&&!distance(points.at(-1)!,p)){
      report('直前の点と異なる位置を指定してください');return
    }
    if(tool==='measure'&&!points.length)measureNormal=normalAtMeasurementStart(p,at)
    points.push(p)
    if(points.length===(tool==='measureAngle'?3:2))finishMeasurement(points)
    else {
      report(tool==='measure'?'測定の終点を指定':points.length===1?'角の頂点を指定':'角度の終点を指定')
      preview(at)
    }
    return
  }
  const p=snap(at)
  if(tool==='point')finishDrawing([{kind:'point',at:p}])
  else if(workspace==='rail'&&(tool==='text'||tool==='arc'))numericDrawing(p)
  else if(tool==='text'){
    points=[p]
    draftFields?.setAnchor(p)
    draftFields?.form.querySelector<HTMLInputElement>('input[type=text]')?.focus()
  }
  else if(tool==='arc'){
    const [center,start]=points
    if(!center){points=[p];draftFields?.setAnchor(p);report('円弧の始点を指定してください')}
    else if(!start){
      if(!distance(center,p)){report('中心と異なる位置を指定してください');return}
      points.push(p)
    } else {
      const items=draftArc(center,start,p)
      if(!items.length){report('始点と異なる方向を指定してください');return}
      finishDrawing(items)
    }
  }
  else if(tool==='polyline') {points.push(p);preview(at);return}
  else if(!points.length) {points=[p];draftFields?.setAnchor(p);report('次の点を指定');return}
  else {
    const a=points[0]
    const items=shape(tool,a,p)
    if(!items.length){report('始点と異なる位置を指定してください');return}
    finishDrawing(items)
    points=[]
  }
  preview(at)
}
function numericDrawing(at=cursor) {
  const kind=part?'placement':tool==='select'?'line':tool
  if(kind==='text'){annotationDialog(at);return}
  const pose=freePose(!part&&points.length?points[0]:at)
  const x=input('number',pose.x),y=input('number',pose.y), x2=input('number',100),y2=input('number',0)
  const relative=input('checkbox','');relative.checked=true
  const third=kind==='measureAngle'?[input('number',100),input('number',100)] as const:undefined
  const arcStart=kind==='arc'&&points.length>1?points[1]:undefined
  const angle=input('number',arcStart?bearing(pose,arcStart):pose.angle)
  const radius=input('number',arcStart?distance(pose,arcStart):100),sweep=input('number',90)
  const offset=input('number',15)
  const fields=[field('X (mm)',x),field('Y (mm)',y)]
  const rectangleDimensions=workspace==='draw'&&kind==='rect'
  if(rectangleDimensions){
    x2.value='1200';y2.value='600'
    fields.push(field('幅 (mm)',x2),field('奥行 (mm)',y2))
  } else if(['line','rect','polyline','dimension','measure','measureAngle'].includes(kind)){
    fields.push(field('第2点 X / ΔX (mm)',x2),field('第2点 Y / ΔY (mm)',y2),field('相対座標',relative))
    if(third)fields.push(field('第3点 X / ΔX (mm)',third[0]),field('第3点 Y / ΔY (mm)',third[1]))
  }
  if(kind==='circle'||kind==='arc')fields.push(field('半径 (mm)',radius))
  if(kind==='arc')fields.push(field('中心角 (°)',sweep))
  if(kind==='arc'||kind==='placement')fields.push(field('角度 (°)',angle))
  if(kind==='dimension')fields.push(field('離れ (mm)',offset))
  dialog('数値入力',fields,()=>{
    const a={x:numeric(x),y:numeric(y)}
    if(kind==='placement') {
      if(part)addEntity([],{...a,angle:numeric(angle)},part)
      return
    }
    let items:Primitive[]
    if(kind==='point') items=[{kind:'point',at:a}]
    else if(kind==='arc'||kind==='circle'){
      const span=kind==='circle'?360:numeric(sweep)
      if(numeric(radius)<=0||!span||Math.abs(span)>360)throw new Error('半径または中心角が範囲外です')
      items=[{kind:'arc',center:a,radius:numeric(radius),start:kind==='circle'?0:numeric(angle),sweep:span}]
    } else {
      let b={x:numeric(x2),y:numeric(y2)}
      if(rectangleDimensions&&(b.x<=0||b.y<=0))throw new Error('幅と奥行には正の寸法を入力してください')
      if(relative.checked)b=add(a,b)
      if(kind==='measure'){finishMeasurement([a,b]);return}
      if(third){
        const c={x:numeric(third[0]),y:numeric(third[1])}
        finishMeasurement([a,b,relative.checked?add(a,c):c]);return
      }
      items=kind==='dimension'?[{kind:'dimension',a,b,offset:numeric(offset)}]:shape(kind,a,b)
    }
    if(!items.length)throw new Error('有効な図形の寸法を入力してください')
    finishDrawing(items)
  })
}
function annotationDialog(at:Point,entity?:Entity) {
  const existing=entity?primitives(entity)[0]:undefined
  const text=existing?.kind==='text'?existing:undefined
  const content=input('text',text?.text??''),size=input('number',text?.size??10),angle=input('number',text?.angle??0)
  content.maxLength=10000
  content.autofocus=true
  const x=input('number',text?.at.x??at.x),y=input('number',text?.at.y??at.y)
  dialog(entity?'文字を編集':'文字を配置',[field('内容',content),field('字高 (mm)',size),
    field('角度 (°)',angle),field('X (mm)',x),field('Y (mm)',y)],()=>{
    const height=numeric(size)
    if(!content.value.trim()||height<=0)throw new Error('文字と正の字高を入力してください')
    const annotation:Extract<Primitive,{kind:'text'}>={kind:'text',at:{x:numeric(x),y:numeric(y)},
      text:content.value,size:height,angle:numeric(angle)}
    if(!entity){addEntity([annotation]);return}
    const current=project().entities.find(e=>e.id===entity.id)
    if(!current||!editable(current))throw new Error('選択した文字を編集できません')
    const local={...annotation,at:transform(sub(annotation.at,current.pose),{...origin,angle:-current.pose.angle}),
      angle:annotation.angle-current.pose.angle}
    commit({...project(),entities:project().entities.map(e=>e===current?{...e,geometry:[local]}:e)})
  })
}
function edit(command:'delete'|'duplicate'|'group'|'ungroup') {
  const items=selection()
  if(!items.length)return
  const current=project()
  if(command==='duplicate'){
    const ids=new Map(items.map(e=>[e.id,uid()])), groups=new Map<string,string>()
    const copies=items.map(e=>{
      if(e.group&&!groups.has(e.group))groups.set(e.group,uid())
      return {...e,id:ids.get(e.id)!,group:e.group?groups.get(e.group):undefined,
        pose:{...e.pose,x:e.pose.x+10,y:e.pose.y-10}}
    })
    const links=current.connections.flatMap(({a,b})=>ids.has(a.entity)&&ids.has(b.entity)?
      [{a:{...a,entity:ids.get(a.entity)!},b:{...b,entity:ids.get(b.entity)!}}]:[])
    selected.clear();copies.forEach(e=>selected.add(e.id))
    commit({...current,entities:[...current.entities,...copies],connections:[...current.connections,...links]})
  } else {
    const group=command==='group'?uid():undefined
    const entities=command==='delete'?current.entities.filter(e=>!selected.has(e.id)):
      current.entities.map(e=>selected.has(e.id)?{...e,group}:e)
    commit({...current,entities})
  }
}
function transformSelection() {
  const items=selection()
  if(!items.length) return
  const chosen=new Set(items.map(item=>item.id))
  const ref=items[0].pose
  const x=input('number',ref.x),y=input('number',ref.y),angle=input('number',ref.angle)
  const layerSelect=choices(project().layers.filter(l=>l.visible&&!l.locked).map(l=>[l.id,l.name] as [string,string]),items[0].layer)
  const changeLayer=input('checkbox','')
  const primitive=items.length===1 && !items[0].part && items[0].geometry.length===1 ? items[0].geometry[0]:undefined
  const corners=items.length===1&&!items[0].part?rectangleCorners(items[0].geometry):undefined
  const width=corners?input('number',Math.abs(corners[1].x-corners[0].x)):undefined
  const depth=corners?input('number',Math.abs(corners[1].y-corners[0].y)):undefined
  const length=primitive?.kind==='line'?input('number',distance(primitive.a,primitive.b)):
    primitive?.kind==='arc'?input('number',primitive.radius):undefined
  dialog('選択プロパティ',[field('X (mm)',x),field('Y (mm)',y),field('回転 (°)',angle),
    field('所属レイヤー変更',changeLayer),field('レイヤー',layerSelect),
    ...(length?[field(primitive?.kind==='arc'?'半径 (mm)':'長さ (mm)',length)]:[]),
    ...(width&&depth?[field('幅 (mm)',width),field('奥行 (mm)',depth)]:[])],()=>{
    const a=numeric(angle)-ref.angle, anchor={x:numeric(x),y:numeric(y)}
    const rigidMove=a!==0||anchor.x!==ref.x||anchor.y!==ref.y
    const targets=rigidMove?moveTargets(chosen):{ids:chosen,blocked:undefined}
    if(targets.blocked)throw new Error(targets.blocked)
    const entities=project().entities.map(e=>{
      if(!targets.ids.has(e.id)) return e
      const offset=place({kind:'point',at:sub(e.pose,ref)},{...anchor,angle:a})
      const pose={...(offset.kind==='point'?offset.at:anchor),angle:e.pose.angle+a}
      let geometry=e.geometry
      if(corners&&width&&depth){
        const [first,second]=corners,w=numeric(width),d=numeric(depth)
        if(w<=0||d<=0)throw new Error('幅と奥行には正の寸法を入力してください')
        geometry=rectangle(first,{x:first.x+w*Math.sign(second.x-first.x),y:first.y+d*Math.sign(second.y-first.y)})
      }
      if(length && primitive){
        const n=numeric(length)
        if(n<=0)throw new Error('正の寸法を入力してください')
        if(primitive.kind==='arc')geometry=[{...primitive,radius:n}]
        if(primitive.kind==='line'){
          const delta=sub(primitive.b,primitive.a), old=distance(primitive.a,primitive.b)
          geometry=[line(primitive.a,add(primitive.a,old?scale(delta,n/old):{x:n,y:0}))]
        }
      }
      return {...e,pose,geometry,layer:changeLayer.checked&&chosen.has(e.id)?layerSelect.value:e.layer}
    })
    commit({...project(),entities})
  })
}
function editPartGeometry() {
  const items=selection()
  const entity=items.length===1?items[0]:undefined
  if(!entity?.part||entity.part.rail)return
  const shapes=primitives(entity).map(shape=>({id:uid(),layer:entity.layer,pose:origin,geometry:[shape]}))
  selected.clear();shapes.forEach(shape=>selected.add(shape.id))
  commit({...project(),entities:project().entities.flatMap(e=>e===entity?shapes:[e])})
  report('部品を図形に分解しました。編集後は部品登録から保存できます')
}
const editableRails=()=>selection().filter(entity=>entity.part?.rail&&editable(entity))
function applyElevation(changes:Map<string,RailElevation>) {
  const current=project()
  commit({...current,entities:current.entities.map(entity=>{
    const elevation=changes.get(entity.id)
    return elevation&&editable(entity)?{...entity,elevation}:entity
  })})
  report(`高さ・橋脚を更新 · ${changes.size}本`)
}
const heightButton=()=>decorateButton(button('高さ・橋脚',()=>safely(()=>editElevation(editableRails(),applyElevation))),'elevation',true)

function renderProperties() {
  draftFields=undefined
  const layerOptions=project().layers.map(l=>[l.id,l.name] as [string,string])
  const active=choices(layerOptions,layerId), row=element('div')
  active.onchange=()=>{layerId=active.value;renderProperties()}
  const items=selection()
  row.className='panel-tools'
  row.setAttribute('role','group')
  row.setAttribute('aria-label','選択の編集')
  const edits=[
    decorateButton(button('移動・回転',transformSelection),'move'),
    decorateButton(button('複製',()=>edit('duplicate')),'copy'),
    decorateButton(button('削除',()=>edit('delete')),'trash'),
    decorateButton(button('グループ化',()=>edit('group')),'group'),
    decorateButton(button('グループ解除',()=>edit('ungroup')),'ungroup'),
  ]
  for(const control of edits){control.disabled=!items.length;row.append(control)}
  const rail=items.length===1?items[0].part:undefined
  properties.replaceChildren(element('h2',`プロパティ · ${items.length} 選択`),row)
  if(workspace==='draw'&&!moving&&!part){
    const draft=newDraft(tool,points[0]??cursor)
    const entity=tool==='select'&&items.length===1?items[0]:undefined
    const existing=entity?entityDraft(entity):undefined
    if(draft){
      draftFields=draftProperties(draft,'作図',finishDrawing)
      properties.append(draftFields.form)
    } else if(entity&&existing){
      const editor=draftProperties(existing,'適用',(geometry,pose)=>{
        const current=project().entities.find(e=>e.id===entity.id)
        if(!current||!editable(current))throw new Error('選択した図形を編集できません')
        commit({...project(),entities:project().entities.map(e=>e===current?{...e,geometry,pose}:e)})
        report('図形を更新しました')
      })
      properties.append(editor.form)
    }
  }
  if(rail?.rail){
    properties.append(element('p',elevationDescription(items[0])))
    if(editable(items[0]))properties.append(heightButton())
  }
  if(rail){
    const label=rail.model&&!rail.name.includes(rail.model)?`${rail.name} ${rail.model}`:rail.name
    const width=rail.rail?.envelope?.width
    properties.append(element('p',`${label}${rail.rail?' · 軌間 '+rail.rail.gauge+' mm':''}${width?' · 幅 '+width+' mm':''}`))
  }
  if(workspace==='draw'&&rail&&!rail.rail)
    properties.append(decorateButton(button('図形に分解',editPartGeometry),'ungroup',true))
  const arc=items.length===1?primitives(items[0]).find(p=>p.kind==='arc'):undefined
  if(arc?.kind==='arc')properties.append(element('p',`半径 ${arc.radius} mm · 中心角 ${arc.sweep}°`))
  if(workspace==='rail'&&items.length===1&&!items[0].part&&items[0].geometry.length===1&&items[0].geometry[0].kind==='text')
    properties.append(decorateButton(button('文字を編集',()=>annotationDialog(origin,items[0])),'edit',true))
  if(part?.rail){
    const ports=element('div')
    ports.className='panel-tools'
    ports.append(decorateButton(button('接続元切替',cyclePort),'reverse',true),
      decorateButton(button('接続先切替',cycleTarget),'endpoints',true))
    properties.append(ports)
  }
  const layerTools=element('div')
  layerTools.className='panel-tools'
  layerTools.setAttribute('role','group')
  layerTools.setAttribute('aria-label','レイヤーの操作')
  layerTools.append(decorateButton(button('レイヤーを追加',()=>layerDialog()),'add'),
    decorateButton(button('作図先レイヤーの設定',()=>layerDialog(layerId)),'options'))
  properties.append(element('h2','レイヤー'),field('作図先',active),layerTools)
  const layers=element('div')
  layers.className='layer-list'
  for(const l of project().layers) {
    const layerRow=element('div'), name=element('span',l.name), swatch=element('span')
    layerRow.className='layer-row'
    layerRow.classList.toggle('is-current',l.id===layerId)
    swatch.className='layer-swatch';swatch.style.backgroundColor=l.color;swatch.setAttribute('aria-hidden','true')
    name.className='layer-name'
    const apply=(key:'visible'|'locked')=>{
      commit({...project(),layers:project().layers.map(old=>old.id===l.id?{...old,[key]:!old[key]}:old)})
      document.getElementById(`layer-${key}-${l.id}`)?.focus({preventScroll:true})
    }
    const visible=decorateButton(button(`${l.name}の表示`,()=>apply('visible')),l.visible?'eye':'eyeOff')
    const locked=decorateButton(button(`${l.name}のロック`,()=>apply('locked')),l.locked?'lock':'unlock')
    visible.id=`layer-visible-${l.id}`;locked.id=`layer-locked-${l.id}`
    visible.setAttribute('aria-pressed',String(l.visible));locked.setAttribute('aria-pressed',String(l.locked))
    layerRow.append(swatch,name,visible,locked)
    layers.append(layerRow)
  }
  properties.append(layers)
}
function layerDialog(id?:string) {
  const existing=project().layers.find(l=>l.id===id), name=input('text',existing?.name??''),color=input('color',existing?.color??'#b6cbd8')
  dialog('レイヤー',[field('名称',name),field('色',color)],()=>{
    if(!name.value.trim())throw new Error('名称を入力してください')
    const value={id:id??uid(),name:name.value.trim(),color:color.value,visible:existing?.visible??true,locked:existing?.locked??false}
    layerId=value.id
    commit({...project(),layers:existing?project().layers.map(l=>l.id===id?value:l):[...project().layers,value]})
  })
}
function zoomFit(onlySelected=false) {
  const bounds=boundsOf(surface.items.filter(i=>!onlySelected||selected.has(i.entity.id)).flatMap<Primitive>(({bounds})=>
    [{kind:'point',at:bounds.min},{kind:'point',at:bounds.max}]))
  if(bounds)fit(surface.view,bounds,canvas.clientWidth,canvas.clientHeight)
  surface.request()
}
const guard=()=>!dirty()||window.confirm('未保存の変更があります。現在の図面を閉じますか？')
function replace(value:Project, restored=false) {
  history=new History(value);saved=restored?emptyProject():value
  selected.clear();cancel();sync();zoomFit()
}
async function openProject() {
  const data=await selectJson()
  if(data===undefined)return
  const value=parseProject(data)
  if(guard())replace(value)
}
function save() {
  jsonDownload(`${project().name}.railcad.json`,project())
  saved=project();recovery();report('図面のダウンロードを開始しました')
}
function saveAs() {
  const name=input('text',project().name)
  dialog('名前を付けて保存',[field('図面名',name)],()=>{
    if(!name.value.trim())throw new Error('名前を入力してください')
    commit({...project(),name:name.value.trim()});save()
  })
}
function cyclePort() {
  if(!part?.rail)return
  portIndex=(portIndex+1)%part.rail.ports.length;preview(cursor)
}
function reverseRail() {
  const rail=part?.rail
  if(!rail)return
  const current=rail.ports[portIndex].id
  const path=rail.paths.find(path=>path.from===current||path.to===current)
  if(!path)return
  const other=path.from===current?path.to:path.from
  portIndex=rail.ports.findIndex(port=>port.id===other)
  preview(cursor)
}
function cycleTarget() {
  if(!part?.rail||!snapOn||!snapOptions.port)return
  const zoom=surface.view.zoom
  const candidates=snapTargets(surface.portsNear(cursor,snapReleasePixels/zoom),surface.occupied,
    part.rail.ports[portIndex],part.rail.gauge,cursor,zoom,heldTarget)
  if(!candidates.length)return
  const index=candidates.findIndex(p=>portKey(p)===heldTarget)
  manualTarget=portKey(candidates[(index+1)%candidates.length])
  preview(cursor)
}
const toolSelect=choices(tools,tool)
toolSelect.setAttribute('aria-label','作図ツール')
function chooseTool(next:Tool) {
  cancel();tool=next;toolSelect.value=next
  if(next==='measure'||next==='measureAngle')report(next==='measure'?'距離を測る最初の点を指定':'角度を測る最初の点を指定')
  else if(next==='text'){
    const notes=project().layers.find(layer=>layer.id==='notes'&&layer.visible&&!layer.locked)
    if(notes)layerId=notes.id
    report('文字を置く位置をクリックするか、数値入力を選択してください')
  } else if(workspace==='draw'){
    const instructions:Record<typeof drawingTools[number][0],string>={select:'図形を選択。Shiftで複数選択',point:'点の位置を指定',line:'線分の始点を指定',
      polyline:'頂点を順に指定し、最後に「確定」',rect:'最初の角を指定するか「数値入力」',
      circle:'円の中心を指定するか「数値入力」',arc:'円弧の中心を指定するか「数値入力」',text:'文字を置く位置を指定',
      dimension:'寸法の始点を指定'}
    report(instructions[next])
  } else report(tools.find(t=>t[0]===tool)![1])
  updateWorkspaceControls()
  if(workspace==='draw'&&newDraft(next,cursor))showDraftPanel()
  renderProperties()
}
toolSelect.onchange=()=>chooseTool(toolSelect.value as Tool)
function toggle(text:string,action:(enabled:boolean)=>void,enabled=false) {
  const node=button(text,()=>{enabled=!enabled;node.setAttribute('aria-pressed',String(enabled));action(enabled)})
  node.setAttribute('aria-pressed',String(enabled));return node
}
function displayDialog() {
  const format=choices([['p','P番号'],['mm','高さ (mm)']],surface.supportLabelMode)
  dialog('表示設定',[field('橋脚ラベル',format),
    element('p','規格高さと一致しない場合は、最も近いP番号を表示します。')],()=>{
    const mode=format.value==='mm'?'mm':'p'
    surface.setSupportLabelMode(mode)
    try { localStorage.setItem(supportLabelPreference,mode) }
    catch { report('橋脚ラベルを変更しました。ブラウザに表示設定を保存できませんでした。') }
  })
}
function snapDialog() {
  const names={grid:'グリッド (10 mm)',end:'端点',mid:'中点',center:'中心',cross:'線分交点',port:'レール端点',
    onGeometry:'線分・円弧上の点（測定）'}
  const inputs=Object.entries(names).map(([key,name])=>{
    const k=key as keyof typeof snapOptions, node=input('checkbox','');node.checked=snapOptions[k]
    return {k,node,label:field(name,node)}
  })
  dialog('スナップ設定',inputs.map(i=>i.label),()=>{
    for(const i of inputs)snapOptions[i.k]=i.node.checked
    preview(cursor)
  })
}
function safely(action:()=>unknown) { try { Promise.resolve(action()).catch(problem) } catch(error){problem(error)} }
const library=new PartLibrary(libraryPanel,choosePart,selection,report)
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing||document.querySelector('dialog[open]'))return
  if(event.key.toLowerCase()==='r'&&part?.rail&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&
    !(event.target instanceof Element&&event.target.closest('input,select,textarea,[contenteditable]'))){
    event.preventDefault()
    if(!event.repeat)reverseRail()
    return
  }
  if(event.key!=='Escape')return
  event.preventDefault()
  selected.clear()
  cancel()
  renderProperties()
  preview(cursor)
})
const fresh=()=>{if(guard())replace(emptyProject())}
const undo=()=>{if(history.undo())sync()}
const redo=()=>{if(history.redo())sync()}
const confirmAction=()=>safely(()=>tool==='polyline'&&!part?finishPolyline():accept(cursor))
const reverseButton=decorateButton(button('向き切替',reverseRail),'reverse',true)
reverseButton.dataset.tooltip='レールの向き切替 (R)'
reverseButton.setAttribute('aria-keyshortcuts','R')
reverseButton.disabled=true
function toolbarGroup(label:string,...controls:HTMLElement[]) {
  const group=element('div')
  group.className='toolbar-group'
  group.setAttribute('role','group')
  group.setAttribute('aria-label',label)
  const row=element('div'), caption=element('span',label)
  row.className='toolbar-controls'
  caption.className='toolbar-caption'
  caption.setAttribute('aria-hidden','true')
  group.append(row,caption)
  row.append(...controls)
  return group
}
function panelToggle(label:string,panel:HTMLElement) {
  const node=button(label,()=>{
    panel.hidden=!panel.hidden
    node.setAttribute('aria-pressed',String(!panel.hidden))
  })
  node.setAttribute('aria-pressed',String(!panel.hidden))
  node.setAttribute('aria-controls',panel.id)
  return node
}
if(matchMedia('(max-width:850px)').matches){libraryPanel.hidden=true;properties.hidden=true}
const libraryToggle=decorateButton(panelToggle('部品パネル',libraryPanel),'library')
const propertiesToggle=decorateButton(panelToggle('プロパティ',properties),'properties')
function showDraftPanel() {
  properties.hidden=false
  propertiesToggle.setAttribute('aria-pressed','true')
}
const changeWorkspace=(next:Workspace)=>{
  if(next===workspace)return
  cancel();setWorkspace(next);renderProperties()
  if(next==='draw')report('作図ツールを選択してください')
}
const railModeButton=button('レール',()=>changeWorkspace('rail'))
const drawModeButton=button('作図',()=>changeWorkspace('draw'))
const railTools=toolbarGroup('作図・配置',toolSelect,decorateButton(button('文字',()=>chooseTool('text')),'text'),
  decorateButton(button('数値入力',()=>numericDrawing()),'coordinates'),reverseButton,
  decorateButton(button('確定',confirmAction),'check'),decorateButton(button('中止',cancel),'cancel'))
const toolIcons=['select','point','line','polyline','rectangle','circle','arc','text','dimension'] as const
const drawingButtons=drawingTools.map(([id,label],index)=>({id,
  button:decorateButton(button(label,()=>chooseTool(id)),toolIcons[index])}))
const drawTools=toolbarGroup('図形',...drawingButtons.map(item=>item.button))
const measureDistance=decorateButton(button('距離測定',()=>chooseTool('measure')),'measure')
const measureAngle=decorateButton(button('角度測定',()=>chooseTool('measureAngle')),'measureAngle')
const perpendicular=decorateButton(toggle('直角補助',enabled=>{measureRightAngle=enabled;preview(cursor)}),'perpendicular')
const moveButton=decorateButton(button('基準点から移動',startMove),'move')
const drawNumeric=decorateButton(button('数値入力',()=>moving?transformSelection():numericDrawing()),'coordinates')
const drawActions=toolbarGroup('作図操作',drawNumeric,
  moveButton,decorateButton(button('部品登録',()=>library.registerSelection()),'add',true),
  decorateButton(button('確定',confirmAction),'check'),decorateButton(button('中止',cancel),'cancel'))
function updateWorkspaceControls() {
  const drawing=workspace==='draw'
  railModeButton.setAttribute('aria-pressed',String(!drawing));drawModeButton.setAttribute('aria-pressed',String(drawing))
  railTools.hidden=drawing;drawTools.hidden=!drawing;drawActions.hidden=!drawing
  drawNumeric.hidden=!part&&!moving&&!measuring()&&tool!=='polyline'
  for(const item of drawingButtons)item.button.setAttribute('aria-pressed',String(!part&&!moving&&item.id===tool))
  measureDistance.setAttribute('aria-pressed',String(tool==='measure'))
  measureAngle.setAttribute('aria-pressed',String(tool==='measureAngle'))
  perpendicular.hidden=tool!=='measure'
  moveButton.setAttribute('aria-pressed',String(!!moving))
}
updateWorkspaceControls()
const trackCheckButton=decorateButton(toggle('線路チェック',value=>{trackCheckOn=value;updateTrackCheck()}),'trackCheck')
trackCheckButton.setAttribute('aria-controls','track-check')
toolbar.append(
  toolbarGroup('パネル',libraryToggle,propertiesToggle),
  toolbarGroup('作業モード',railModeButton,drawModeButton),
  toolbarGroup('ファイル',decorateButton(button('新規',fresh),'newFile'),
    decorateButton(button('開く',()=>safely(openProject)),'open'),decorateButton(button('保存',save),'save'),
    decorateButton(button('別名保存',saveAs),'saveAs'),
    decorateButton(button('出力',()=>exportDialog(project(),selected)),'export',true),
    decorateButton(button('部品表',()=>partsDialog(project())),'parts',true)),
  toolbarGroup('履歴',decorateButton(button('元に戻す',undo),'undo'),decorateButton(button('やり直す',redo),'redo')),
  railTools,drawTools,drawActions,
  toolbarGroup('高架と橋脚',heightButton(),
    decorateButton(button('橋脚を自動配置',()=>safely(()=>assignPierSequence(project(),editableRails(),applyElevation))),'piers'),
    decorateButton(button('立体交差チェック',()=>showElevationCheck(project())),'crossing')),
  toolbarGroup('測定',measureDistance,measureAngle,perpendicular),
  toolbarGroup('表示',decorateButton(button('全体表示',()=>zoomFit()),'fit'),
    decorateButton(button('選択表示',()=>zoomFit(true)),'fitSelection'),
    decorateButton(toggle('グリッド',value=>{surface.grid=value;surface.request()},true),'grid'),
    decorateButton(toggle('継ぎ目',value=>{surface.showJoints=value;surface.request()},true),'seams'),
    decorateButton(toggle('未接続端点',value=>{surface.showPorts=value;surface.request()}),'endpoints'),trackCheckButton,
    decorateButton(button('表示設定',displayDialog),'options')),
  toolbarGroup('スナップ・補助',decorateButton(toggle('スナップ',value=>{snapOn=value;preview(cursor)},true),'snap'),
    decorateButton(button('スナップ設定',snapDialog),'options'),
    decorateButton(toggle('整列ガイド',value=>{alignParts=value;preview(cursor);if(!part)report(value?'整列ガイド有効。部品の配置時に表示します':'整列ガイド無効')}),'align'),
    decorateButton(toggle('直交',value=>{ortho=value;preview(cursor)}),'orthogonal')))

let start:Point|undefined, last:Point|undefined, pan=false
function clearPointerDrag() {
  if(pointerDrag){surface.mark=undefined;surface.guides=[]}
  pointerDrag=undefined
  if(surface.dragPreview){
    surface.dragPreview=undefined
    canvas.classList.remove('is-dragging')
  }
}
const screen=(e:PointerEvent|WheelEvent):Point=>{
  const rect=canvas.getBoundingClientRect();return{x:e.clientX-rect.left,y:e.clientY-rect.top}
}
const box=(a:Point,b:Point)=>({min:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y)},max:{x:Math.max(a.x,b.x),y:Math.max(a.y,b.y)}})
function previewCursor() { preview(cursor) }
canvas.onwheel=e=>{
  e.preventDefault()
  const at=screen(e)
  surface.view.zoomAt(at,Math.exp(-Math.sign(e.deltaY)*.16))
  cursor=surface.view.world(at);surface.requestPreview(previewCursor)
}
canvas.onpointerdown=e=>{
  if(e.button!==0 && e.button!==1)return
  e.preventDefault();canvas.focus();canvas.setPointerCapture(e.pointerId)
  const p=screen(e);pointers.set(e.pointerId,p)
  if(pointers.size>1){gesture=true;clearPointerDrag();surface.box=undefined;surface.request();return}
  start=p;last=p;pan=e.button===1;gesture=false
  clearPointerDrag()
  if(e.button===0&&e.pointerType!=='touch'&&!e.shiftKey&&tool==='select'&&!part&&!moving&&selected.size){
    const anchor=surface.view.world(p), hit=drawingAt(anchor)
    if(hit&&selected.has(hit.entity.id)){
      const targets=moveTargets(selected)
      pointerDrag={...targets,ports:movePorts(targets.ids),anchor}
    }
  }
}
function movePointer(e:PointerEvent) {
  const p=screen(e)
  if(e.pointerType==='mouse'&&e.buttons===0&&pointers.has(e.pointerId))cancelPointer(e)
  if(pointers.has(e.pointerId)){
    const previous=pointers.get(e.pointerId)!
    pointers.set(e.pointerId,p)
    if(pointers.size===2){
      const other=[...pointers.entries()].find(([id])=>id!==e.pointerId)![1]
      const before=scale(add(previous,other),.5),after=scale(add(p,other),.5)
      const old=distance(previous,other)
      if(old>0)surface.view.zoomAt(before,distance(p,other)/old)
      surface.view.x+=after.x-before.x;surface.view.y+=after.y-before.y
    } else if(!gesture && last && start) {
      if(pan){surface.view.x+=p.x-last.x;surface.view.y+=p.y-last.y}
      else if(tool==='select'&&!part&&!moving&&(surface.dragPreview||surface.box||distance(start,p)>5)){
        if(pointerDrag){
          if(pointerDrag.blocked)report(pointerDrag.blocked)
          else if(!surface.dragPreview){
            surface.beginDrag(pointerDrag.ids)
            canvas.classList.add('is-dragging')
          }
        } else surface.box=box(surface.view.world(start),surface.view.world(p))
      }
      last=p
    }
  }
  cursor=surface.view.world(p);surface.requestPreview(previewCursor)
}
function releasePointer(e:PointerEvent) {
  if(!pointers.delete(e.pointerId)||gesture||pan)return
  const p=screen(e), at=surface.view.world(p);cursor=at
  const travelled=start!==undefined&&distance(start,p)>5
  const drag=surface.dragPreview||travelled?pointerDrag:undefined
  const pose=drag&&!drag.blocked?movePose(drag,drag.anchor,at):undefined
  clearPointerDrag()
  if(drag){
    if(drag.blocked)report(drag.blocked)
    else if(pose)commitMove(drag,pose)
    preview(at)
  } else if(start&&tool==='select'&&!part&&!moving&&(surface.box||travelled)){
    const bounds=box(surface.view.world(start),at)
    if(!e.shiftKey)selected.clear()
    for(const item of surface.items)if(!item.layer.locked&&overlap(bounds,item.bounds))selected.add(item.entity.id)
    surface.box=undefined;renderProperties();surface.request()
  } else if(part && e.pointerType==='touch')preview(at)
  else safely(()=>accept(at,e.shiftKey))
}
function cancelPointer(e:PointerEvent) {
  if(!pointers.delete(e.pointerId))return
  gesture=true;clearPointerDrag();surface.box=undefined;surface.request()
}
canvas.onpointermove=movePointer
window.addEventListener('pointermove',e=>{
  if(e.target!==canvas&&pointers.has(e.pointerId))movePointer(e)
})
window.addEventListener('pointerup',releasePointer)
window.addEventListener('pointercancel',cancelPointer)
window.addEventListener('blur',()=>{
  if(!pointers.size)return
  pointers.clear();gesture=true;clearPointerDrag();surface.box=undefined;surface.request()
})
canvas.onkeydown=e=>{
  const key=e.key.toLowerCase(), modifier=e.ctrlKey||e.metaKey
  let action:(()=>unknown)|undefined
  if(modifier){
    if(key==='z')action=e.shiftKey?redo:undo
    if(key==='y')action=redo
    if(key==='s')action=e.shiftKey?saveAs:save
    if(key==='o')action=openProject
    if(key==='n')action=fresh
    if(key==='a')action=()=>{for(const i of surface.items)if(!i.layer.locked)selected.add(i.entity.id);renderProperties();surface.request()}
    if(key==='c')action=()=>{clipboard=structuredClone(selection())}
    if(key==='v')action=()=>{
      if(!clipboard.length||!layer().visible||layer().locked)return
      const copies=clipboard.map(e=>({...e,id:uid(),group:undefined,layer:layerId,pose:{...e.pose,x:e.pose.x+10,y:e.pose.y-10}}))
      selected.clear();copies.forEach(e=>selected.add(e.id))
      commit({...project(),entities:[...project().entities,...copies]})
    }
  } else {
    if(key==='delete')action=()=>edit('delete')
    if(key==='f')action=()=>zoomFit()
    if(key==='enter')action=confirmAction
    if(key==='tab'&&part?.rail)action=e.shiftKey?cycleTarget:cyclePort
  }
  if(action){e.preventDefault();safely(action)}
}
window.onbeforeunload=e=>{if(dirty()){e.preventDefault();e.returnValue=''}}
sync()
void (async()=>{
  await library.initialize()
  try {
    const data=await read('recovery')
    if(data!==undefined && !dirty()) {
      const restored=parseProject(data)
      if(window.confirm('前回の自動保存から図面を復元しますか？')) replace(restored,true)
      else await write('recovery',undefined)
    }
    if(!dirty())report('選択')
  } catch(error){problem(error)}
  finally{ready=true;if(dirty())recovery()}
})()
if('serviceWorker' in navigator && (import.meta as ImportMeta & { env?: { PROD: boolean } }).env?.PROD !== false) {
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register(new URL('sw.js',document.baseURI)).then(async registration=>{
      await navigator.serviceWorker.ready
      const state=element('span','オフライン準備済み')
      document.querySelector('footer')!.append(state)
      const update=()=>{
        const worker=registration.installing
        if(!worker)return
        state.textContent='オフラインデータを更新中'
        worker.addEventListener('statechange',()=>{
          if(worker.state==='installed')state.textContent='次回起動時に更新'
          if(worker.state==='redundant')state.textContent='オフラインデータの更新を確認してください'
        })
      }
      if(registration.waiting)state.textContent='次回起動時に更新'
      registration.addEventListener('updatefound',update)
      update()
    }).catch(()=>report('オフラインキャッシュの準備に失敗しました'))
  })
}

