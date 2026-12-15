import { bearing, distance, line, rectangle, rectangleCorners, sub, transform,
  type Point, type Pose, type Primitive } from './geometry.ts'
import { origin, type Entity } from './model.ts'
import { element, field, input, numeric } from './ui.ts'

const labels = {point:'点',line:'線分',rect:'長方形',circle:'円',arc:'円弧',text:'文字',dimension:'寸法線'}
type DraftKind = keyof typeof labels
type DraftShape = { at: Point; angle: number } & (
  { kind:'point' } | { kind:'line'; length:number } |
  { kind:'rect'; width:number; depth:number; direction:Point } |
  { kind:'circle'|'arc'; radius:number; sweep:number } |
  { kind:'text'; text:string; size:number } | { kind:'dimension'; length:number; offset:number }
)

export function newDraft(kind:string,at:Point):DraftShape|undefined {
  const base={at,angle:0}
  switch(kind){
    case 'point':return {...base,kind}
    case 'line':return {...base,kind,length:100}
    case 'rect':return {...base,kind,width:1200,depth:600,direction:{x:1,y:1}}
    case 'circle':
    case 'arc':return {...base,kind,radius:100,sweep:kind==='circle'?360:90}
    case 'text':return {...base,kind,text:'',size:10}
    case 'dimension':return {...base,kind,length:100,offset:15}
  }
}

export function entityDraft(entity:Entity):DraftShape|undefined {
  if(entity.part)return
  const corners=rectangleCorners(entity.geometry),pose=entity.pose
  if(corners){
    const [a,b]=corners,delta=sub(b,a)
    return {kind:'rect',at:transform(a,pose),angle:pose.angle,width:Math.abs(delta.x),depth:Math.abs(delta.y),
      direction:{x:Math.sign(delta.x),y:Math.sign(delta.y)}}
  }
  if(entity.geometry.length!==1)return
  const shape=entity.geometry[0]
  switch(shape.kind){
    case 'point':return {kind:shape.kind,at:transform(shape.at,pose),angle:0}
    case 'line':
    case 'dimension':return {...shape,at:transform(shape.a,pose),
      angle:pose.angle+bearing(shape.a,shape.b),length:distance(shape.a,shape.b)}
    case 'arc':return {...shape,kind:Math.abs(shape.sweep)===360?'circle':'arc',
      at:transform(shape.center,pose),angle:pose.angle+shape.start}
    case 'text':return {...shape,at:transform(shape.at,pose),angle:pose.angle+shape.angle}
  }
}

export function closedShapeArea(entity:Entity,at:Point):number|undefined {
  if(entity.part?.rail)return
  const shape=entity.part?entityDraft({...entity,part:undefined,geometry:entity.part.geometry}):entityDraft(entity)
  if(shape?.kind==='circle'&&distance(shape.at,at)<shape.radius)return Math.PI*shape.radius**2
  if(shape?.kind!=='rect')return
  const local=transform(sub(at,shape.at),{...origin,angle:-shape.angle})
  const x=local.x*shape.direction.x,y=local.y*shape.direction.y
  if(x>0&&x<shape.width&&y>0&&y<shape.depth)return shape.width*shape.depth
}

export function draftProperties(shape:DraftShape,action:'作図'|'適用',apply:(geometry:Primitive[],pose:Pose)=>void) {
  const form=element('form'), heading=element('h3',labels[shape.kind])
  const fields=element('div'), error=element('p')
  form.className='draft-properties'
  fields.className='draft-fields'
  error.className='draft-error';error.setAttribute('role','alert')
  const x=input('number',shape.at.x),y=input('number',shape.at.y)
  const angle=input('number',shape.angle)
  fields.append(field('X (mm)',x),field('Y (mm)',y))
  const sizeField=(label:string,value:number,positive=false)=>{
    const node=input('number',value)
    fields.append(field(label,node))
    return ()=>{
      const amount=numeric(node)
      if(positive&&amount<=0)throw new Error(`${label}には正の値を入力してください`)
      return amount
    }
  }
  const angleVisible=shape.kind!=='point'&&shape.kind!=='circle'
  let geometry:()=>Primitive[]
  switch(shape.kind){
    case 'point':geometry=()=>[{kind:'point',at:origin}];break
    case 'line': {
      const length=sizeField('長さ (mm)',shape.length,true)
      geometry=()=>[line(origin,{x:length(),y:0})];break
    }
    case 'rect': {
      const width=sizeField('幅 (mm)',shape.width,true),depth=sizeField('奥行 (mm)',shape.depth,true)
      geometry=()=>rectangle(origin,{x:width()*shape.direction.x,y:depth()*shape.direction.y});break
    }
    case 'circle':
    case 'arc': {
      const radius=sizeField('半径 (mm)',shape.radius,true)
      const sweep=shape.kind==='arc'?sizeField('中心角 (°)',shape.sweep):()=>shape.sweep
      geometry=()=>{
        const span=sweep()
        if(!span||Math.abs(span)>360)throw new Error('中心角は0°を除く±360°以内で入力してください')
        return [{kind:'arc',center:origin,radius:radius(),start:0,sweep:span}]
      };break
    }
    case 'text': {
      const content=input('text',shape.text)
      content.maxLength=10000
      const label=field('内容',content)
      label.className='draft-wide';fields.prepend(label)
      const size=sizeField('字高 (mm)',shape.size,true)
      geometry=()=>{
        if(!content.value.trim())throw new Error('文字を入力してください')
        return [{kind:'text',at:origin,angle:0,text:content.value,size:size()}]
      };break
    }
    case 'dimension': {
      const length=sizeField('長さ (mm)',shape.length,true),offset=sizeField('離れ (mm)',shape.offset)
      geometry=()=>[{kind:'dimension',a:origin,b:{x:length(),y:0},offset:offset()}];break
    }
  }
  if(angleVisible)fields.append(field(shape.kind==='arc'?'開始角 (°)':'角度 (°)',angle))
  const submit=element('button',action);submit.type='submit'
  form.append(heading,fields,submit,error)
  form.onsubmit=event=>{
    event.preventDefault();error.textContent=''
    try{apply(geometry(),{x:numeric(x),y:numeric(y),angle:angleVisible?numeric(angle):0})}
    catch(cause){error.textContent=cause instanceof Error?cause.message:String(cause)}
  }
  return { form, setAnchor(at: Point){x.value=String(at.x);y.value=String(at.y)} }
}
