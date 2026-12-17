import { angleError, distance, type Primitive } from './geometry.ts'
import { type Entity, type Library, type Part, type Project } from './model.ts'
import { validElevation } from './elevation.ts'
import { angleTolerance, endpointKey, positionTolerance, retainedConnections, segmentEnds } from './rails.ts'

function requireValue(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`形式または値が不正です（${field}）`)
}
type RecordValue = Record<string,unknown>
function object(value: unknown, field: string): RecordValue {
  requireValue(value && typeof value==='object' && !Array.isArray(value),field)
  return value as RecordValue
}
function string(value: unknown, field: string, nonempty=false): string {
  requireValue(typeof value==='string' && value.length<=10000 && (!nonempty || value.trim()),field)
  return value
}
function number(value: unknown, field: string): number {
  requireValue(typeof value==='number' && Number.isFinite(value) && Math.abs(value)<=1e12,field)
  return value
}
function array(value: unknown, field: string): unknown[] {
  requireValue(Array.isArray(value) && value.length<=100000,field)
  return value
}
function point(value: unknown, field: string) {
  const p=object(value,field)
  return {x:number(p.x,field+'.x'),y:number(p.y,field+'.y')}
}
function primitive(value: unknown): Primitive {
  const p=object(value,'図形')
  switch(p.kind) {
    case 'line': return {kind:p.kind,a:point(p.a,'始点'),b:point(p.b,'終点')}
    case 'dimension': return {kind:p.kind,a:point(p.a,'始点'),b:point(p.b,'終点'),offset:number(p.offset,'寸法位置')}
    case 'point': return {kind:p.kind,at:point(p.at,'座標')}
    case 'text': {
      const size=number(p.size,'字高')
      requireValue(size>0,'字高')
      return {kind:p.kind,at:point(p.at,'座標'),text:string(p.text,'文字'),size,angle:number(p.angle,'文字角度')}
    }
    case 'arc': {
      const radius=number(p.radius,'半径'), sweep=number(p.sweep,'中心角')
      requireValue(radius>0 && sweep!==0 && Math.abs(sweep)<=360,'円弧')
      return {kind:p.kind,center:point(p.center,'中心'),radius,start:number(p.start,'開始角'),sweep}
    }
    default: throw new Error('未対応の図形種別です')
  }
}
function unique(ids: string[], field: string) {
  requireValue(new Set(ids).size===ids.length,field)
}
export function parsePart(value: unknown, userOnly=false): Part {
  const p=object(value,'部品'), revision=number(p.revision,'版')
  requireValue(Number.isSafeInteger(revision) && revision>=1,'版')
  const part: Part = {id:string(p.id,'部品ID',true),revision,name:string(p.name,'部品名',true),
    category:string(p.category,'カテゴリ'),manufacturer:string(p.manufacturer,'メーカー'),
    model:string(p.model,'型番'),description:string(p.description,'説明'),
    geometry:array(p.geometry,'部品形状').map(primitive)}
  requireValue(part.geometry.length,'部品形状')
  if (p.rail===undefined) return part
  const r=object(p.rail,'レール'), source=object(r.source,'根拠'), gauge=number(r.gauge,'軌間')
  const state=source.state
  requireValue(gauge>0 && (state==='user' || !userOnly && (state==='verified'||state==='test')),'軌間・確認状態')
  const ports=array(r.ports,'端点').map(value=>{
    const p=object(value,'端点')
    return {id:string(p.id,'端点ID',true),at:point(p.at,'端点座標'),angle:number(p.angle,'端点方向'),
      standard:string(p.standard,'接続規格')}
  })
  unique(ports.map(p=>p.id),'端点ID重複')
  requireValue(ports.length>=2,'端点数')
  const usedPorts=new Set<string>(), usedSegments=new Set<number>()
  const portMap=new Map(ports.map(p=>[p.id,p]))
  const matches=(a:{at:{x:number;y:number};angle:number},b:typeof a, offset=0)=>
    distance(a.at,b.at)<=positionTolerance && Math.abs(angleError(a.angle-b.angle-offset))<=angleTolerance
  const paths=array(r.paths,'経路').map(value=>{
    const path=object(value,'経路'), from=string(path.from,'経路始点'), to=string(path.to,'経路終点')
    const a=portMap.get(from), b=portMap.get(to)
    requireValue(a && b && from!==to,'経路端点')
    const segments=array(path.segments,'経路の図形番号').map(value=>number(value,'図形番号'))
    requireValue(segments.length,'空の経路')
    let previous=a
    for (const index of segments) {
      requireValue(Number.isInteger(index) && index>=0 && index<part.geometry.length,'図形番号')
      const ends=segmentEnds(part.geometry[index])
      requireValue(ends,'レールの図形は直線または円弧が必要です')
      const offset=previous===a ? 0 : 180
      if (matches(previous,ends[0],offset)) previous={...previous,...ends[1]}
      else if (matches(previous,ends[1],offset)) previous={...previous,...ends[0]}
      else throw new Error('経路の座標または接線が一致しません')
      usedSegments.add(index)
    }
    requireValue(matches(previous,b),'経路終点が一致しません')
    usedPorts.add(from); usedPorts.add(to)
    return {from,to,segments}
  })
  requireValue(usedPorts.size===ports.length && usedSegments.size===part.geometry.length,'未使用の端点または図形')
  part.rail={gauge,ports,paths,source:{state}}
  if(r.bridgeStyle!==undefined){
    requireValue(r.bridgeStyle==='truss'||r.bridgeStyle==='bowstring'||r.bridgeStyle==='concrete','橋の表示形式')
    part.rail.bridgeStyle=r.bridgeStyle
  }
  if(r.envelope!==undefined){
    const envelope=object(r.envelope,'外形'), width=number(envelope.width,'外形幅')
    requireValue(width>=gauge,'外形幅')
    part.rail.envelope={width,source:string(envelope.source,'外形の根拠',true)}
  }
  if (state==='verified') {
    const evidence=string(source.evidence,'寸法の根拠',true)
    const url=source.url===undefined?undefined:string(source.url,'公式資料URL',true)
    if(url)requireValue(/^https:\/\//i.test(url),'公式資料URL')
    if(source.file!==undefined||source.page!==undefined){
      const page=number(source.page,'資料ページ')
      requireValue(Number.isInteger(page) && page>0,'資料ページ')
      part.rail.source={state,page,file:string(source.file,'資料名',true),evidence}
    } else {
      requireValue(url,'公式資料URL')
      part.rail.source={state,evidence}
    }
    if(url)part.rail.source.url=url
  }
  return part
}
export function parseLibrary(value: unknown): Library {
  const l=object(value,'ライブラリ')
  requireValue(l.format==='railcad-library' && l.version===1,'ライブラリの形式・版')
  const parts=array(l.parts,'部品一覧').map(p=>parsePart(p,true))
  const favorites=array(l.favorites,'お気に入り').map(id=>string(id,'お気に入りID',true))
  unique(parts.map(p=>p.id),'部品ID重複'); unique(favorites,'お気に入りID重複')
  return {format:l.format,version:1,parts,favorites}
}
export function parseProject(value: unknown): Project {
  const p=object(value,'図面')
  requireValue(p.format==='railcad-project' && p.version===1,'図面の形式・版')
  const layers=array(p.layers,'レイヤー').map(value=>{
    const l=object(value,'レイヤー'), color=string(l.color,'色')
    requireValue(/^#[0-9a-f]{6}$/i.test(color) && typeof l.visible==='boolean' && typeof l.locked==='boolean','レイヤー設定')
    return {id:string(l.id,'レイヤーID',true),name:string(l.name,'レイヤー名',true),color,visible:l.visible,locked:l.locked}
  })
  unique(layers.map(l=>l.id),'レイヤーID重複')
  requireValue(layers.length,'レイヤーがありません')
  const layerIds=new Set(layers.map(l=>l.id))
  const entities=array(p.entities,'配置一覧').map(value=>{
    const e=object(value,'配置'), layer=string(e.layer,'所属レイヤー'), pose=object(e.pose,'配置座標')
    requireValue(layerIds.has(layer),'所属レイヤー参照')
    const geometry=array(e.geometry,'図形一覧').map(primitive)
    const part=e.part===undefined ? undefined:parsePart(e.part)
    requireValue(part ? geometry.length===0 : geometry.length>0,'配置の形状')
    const entity:Entity={id:string(e.id,'配置ID',true),layer,pose:{...point(pose,'配置座標'),angle:number(pose.angle,'配置角度')},
      geometry,part,group:e.group===undefined ? undefined:string(e.group,'グループID',true)}
    if(e.elevation!==undefined){
      const h=object(e.elevation,'線路の高さ')
      requireValue(h.supportPlan===undefined||h.supportPlan===true,'橋脚配置計画')
      const elevation={start:number(h.start,'始点の高さ'),end:number(h.end,'終点の高さ'),
        startPier:h.startPier===undefined?undefined:string(h.startPier,'始点の橋脚',true),
        endPier:h.endPier===undefined?undefined:string(h.endPier,'終点の橋脚',true),
        ...(h.supportPlan?{supportPlan:true as const}:{})}
      requireValue(validElevation(entity,elevation),'線路の高さと橋脚の組み合わせ')
      entity.elevation=elevation
    }
    return entity
  })
  unique(entities.map(e=>e.id),'配置ID重複')
  const endpoint=(value:unknown)=>{
    const e=object(value,'接続端点')
    return {entity:string(e.entity,'配置ID',true),port:string(e.port,'端点ID',true)}
  }
  const connections=array(p.connections,'接続一覧').map(value=>{
    const c=object(value,'接続')
    return {a:endpoint(c.a),b:endpoint(c.b)}
  })
  unique(connections.flatMap(c=>[endpointKey(c.a),endpointKey(c.b)]),'接続端点の重複使用')
  const project: Project={format:p.format,version:1,name:string(p.name,'図面名',true),layers,entities,connections}
  requireValue(retainedConnections(project).length===connections.length,'接続の参照・幾何・規格')
  return project
}

