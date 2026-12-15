import { line, View, type Arc, type Line } from './geometry.ts'
import { fit, paintTrack, trackBounds, trackDrawing } from './canvas.ts'
import { segmentEnds, type Part, type Rail } from './model.ts'
import { button, choices, dialog, element, field, input, numeric } from './ui.ts'

type Segment=Line|Arc
type Template='line'|'arc'|'turnout'
type RailGeometry={geometry:Segment[]; rail:Rail}

export function railTemplate(kind:Template,length:number,radius:number,sweep:number,gauge:number,standard:string):RailGeometry {
  if(kind!=='arc'&&length<=0)throw new Error('長さには正の値を入力してください')
  if(kind!=='line'&&(radius<=0||!sweep||Math.abs(sweep)>=360))
    throw new Error('半径は正の値、曲がる角度は0°より大きく360°未満にしてください')
  const first={x:0,y:0}
  const geometry:Segment[]=[]
  if(kind!=='arc')geometry.push(line(first,{x:length,y:0}))
  if(kind!=='line'){
    const sign=Math.sign(sweep)
    geometry.push({kind:'arc',center:{x:0,y:sign*radius},radius,start:-90*sign,sweep})
  }
  const start=segmentEnds(geometry[0])![0]
  const ports=[{id:'A',...start,standard},...geometry.map((segment,i)=>({
    id:i===0?'B':'C',...segmentEnds(segment)![1],standard,
  }))]
  return {geometry,rail:{gauge,ports,paths:ports.slice(1).map((port,i)=>({from:'A',to:port.id,segments:[i]})),
    source:{state:'user'}}}
}

function editableRows<T>(title:string,items:T[],make:(value:T)=>{node:HTMLElement;read:()=>T},blank:()=>T) {
  const panel=element('fieldset'), list=element('div')
  panel.className='rail-detail'
  const readers:(()=>T)[]=[]
  function append(value:T){
    const {node,read}=make(value)
    readers.push(read)
    node.append(button('この行を削除',()=>{readers.splice(readers.indexOf(read),1);node.remove()}))
    list.append(node)
  }
  items.forEach(append)
  panel.append(element('legend',title),list,button('追加',()=>append(blank())))
  return {panel,read:()=>readers.map(read=>read())}
}
function row() {const node=element('div');node.className='rail-editor-row';return node}
function segmentRow(value:Segment){
  const node=row(),kind=choices([['line','直線'],['arc','円弧']],value.kind)
  const a=input('number',value.kind==='line'?value.a.x:0),b=input('number',value.kind==='line'?value.a.y:0)
  const c=input('number',value.kind==='line'?value.b.x:100),d=input('number',value.kind==='line'?value.b.y:0)
  const x=input('number',value.kind==='arc'?value.center.x:0),y=input('number',value.kind==='arc'?value.center.y:100)
  const r=input('number',value.kind==='arc'?value.radius:100),s=input('number',value.kind==='arc'?value.start:-90)
  const w=input('number',value.kind==='arc'?value.sweep:45)
  const straight=[field('始点 X',a),field('始点 Y',b),field('終点 X',c),field('終点 Y',d)]
  const curve=[field('中心 X',x),field('中心 Y',y),field('半径 (mm)',r),field('開始角 (°)',s),field('中心角 (°)',w)]
  const update=()=>{straight.forEach(f=>f.hidden=kind.value!=='line');curve.forEach(f=>f.hidden=kind.value!=='arc')}
  kind.onchange=update;update()
  node.append(field('形状',kind),...straight,...curve)
  return {node,read:():Segment=>kind.value==='line'?line({x:numeric(a),y:numeric(b)},{x:numeric(c),y:numeric(d)}):
    {kind:'arc',center:{x:numeric(x),y:numeric(y)},radius:numeric(r),start:numeric(s),sweep:numeric(w)}}
}
function portRow(port:Rail['ports'][number]){
  const node=row(),id=input('text',port.id),standard=input('text',port.standard)
  const x=input('number',port.at.x),y=input('number',port.at.y),angle=input('number',port.angle)
  node.append(field('端点名',id),field('X (mm)',x),field('Y (mm)',y),field('外向き角 (°)',angle),field('接続規格',standard))
  return {node,read:()=>({id:id.value.trim(),at:{x:numeric(x),y:numeric(y)},angle:numeric(angle),standard:standard.value.trim()})}
}
function pathRow(path:Rail['paths'][number]){
  const node=row(),from=input('text',path.from),to=input('text',path.to)
  const segments=input('text',path.segments.map(n=>n+1).join(', '))
  node.append(field('始点名',from),field('終点名',to),field('通る図形番号（例 1, 2）',segments))
  return {node,read:()=>{
    const values=segments.value.split(/[,、]/).map(value=>value.trim())
    if(values.some(value=>!/^[1-9][0-9]*$/.test(value)))throw new Error('経路には、通る順に図形番号を入力してください（例 3, 2）')
    return {from:from.value.trim(),to:to.value.trim(),segments:values.map(value=>Number(value)-1)}
  }}
}

export function openRailEditor(existing:Part|undefined,tomixStandard:string|undefined,save:(part:RailGeometry&{
  name:string;model:string;category:string;description:string
})=>Promise<void>){
  const name=input('text',existing?.name??''),model=input('text',existing?.model??'')
  const category=input('text',existing?.category??'自作レール'),description=input('text',existing?.description??'')
  const gauge=input('number',existing?.rail?.gauge??9)
  const width=input('number',existing?.rail?.envelope?.width??'')
  const mode=choices([['line','直線'],['arc','曲線'],['turnout','分岐'],['detail','詳細']],existing?'detail':'line')
  const length=input('number',100),radius=input('number',280),sweep=input('number',45)
  const direction=choices([['left','左'],['right','右']])
  const standards:[string,string][]=[['user-rail','自作レール共通'],['','接続規格なし']]
  if(tomixStandard)standards.push([tomixStandard,'TOMIXと互換（確認済みの場合）'])
  const standard=choices(standards)
  const basic=element('div');basic.className='rail-editor-row'
  const lengthField=field('直線の長さ (mm)',length),curveFields=[
    field('曲線半径 (mm)',radius),field('曲がる角度 (°)',sweep),field('曲がる向き',direction),
  ]
  basic.append(lengthField,...curveFields,field('接続規格',standard))
  const sample=railTemplate('line',100,0,0,9,'user-rail')
  const original=existing?.rail??sample.rail
  const detailed=element('div')
  const segments=editableRows('中心線（上から1番、2番…）',(existing?.geometry as Segment[]|undefined)??sample.geometry,
    segmentRow,()=>line({x:0,y:0},{x:100,y:0}))
  const ports=editableRows('接続端点',original.ports,portRow,()=>({id:'',at:{x:0,y:0},angle:0,standard:'user-rail'}))
  const paths=editableRows('通行経路',original.paths,pathRow,()=>({from:'A',to:'B',segments:[0]}))
  detailed.append(segments.panel,ports.panel,paths.panel)
  const preview=element('canvas');preview.className='rail-editor-preview';preview.width=440;preview.height=120
  preview.setAttribute('aria-label','自作レールのプレビュー')
  function read():RailGeometry{
    const trackGauge=numeric(gauge)
    if(trackGauge<=0)throw new Error('軌間には正の値を入力してください')
    const bedWidth=width.value===''?undefined:numeric(width)
    if(bedWidth!==undefined&&bedWidth<trackGauge)throw new Error('外形幅は軌間以上の値を入力してください')
    const envelope=bedWidth===undefined?undefined:{width:bedWidth,
      source:original.envelope?.width===bedWidth?original.envelope.source:'ユーザー入力'}
    const kind=mode.value as Template|'detail'
    if(kind==='detail')return {geometry:segments.read(),rail:{gauge:trackGauge,ports:ports.read(),paths:paths.read(),
      envelope,source:{state:'user'}}}
    const angle=kind==='line'?0:numeric(sweep)
    if(kind!=='line'&&angle<=0)throw new Error('曲がる角度には正の値を入力してください')
    const value=railTemplate(kind,kind==='arc'?0:numeric(length),kind==='line'?0:numeric(radius),
      direction.value==='right'?-angle:angle,trackGauge,standard.value)
    if(envelope)value.rail.envelope=envelope
    return value
  }
  function update(){
    const detail=mode.value==='detail'
    basic.hidden=detail;detailed.hidden=!detail
    lengthField.hidden=mode.value==='arc';curveFields.forEach(f=>f.hidden=mode.value==='line')
    const ctx=preview.getContext('2d')!
    ctx.clearRect(0,0,preview.width,preview.height)
    try {
      const value=read(), track=trackDrawing(value.geometry,value.rail.gauge,value.rail.envelope?.width),bounds=trackBounds(track)
      if(bounds){const view=new View();fit(view,bounds,preview.width,preview.height,10);paintTrack(ctx,view,track)}
    } catch { /* Incomplete fields are reported when saving. */ }
  }
  const metadata=row()
  metadata.append(field('名称',name),field('型番',model),field('カテゴリ',category),field('説明',description),
    field('軌間 (mm)',gauge),field('外形幅 (mm・任意)',width),field('作成方法',mode))
  const panel=dialog('マイライブラリ · 自作レール',[metadata,basic,detailed,preview],()=>save({
    ...read(),name:name.value.trim(),model:model.value.trim(),category:category.value.trim(),description:description.value,
  }),'マイライブラリに保存')
  panel.addEventListener('input',update)
  panel.addEventListener('change',update)
  panel.addEventListener('click',()=>queueMicrotask(update))
  update()
}
