import { add, distance, line, scale, sub, type Line } from './geometry.ts'
import { type BridgeStyle, type Part } from './model.ts'
import { standardRails } from './rail-catalog.ts'

// Look up the display style for older snapshots without replacing their rail geometry.
const catalogStyles=new Map(standardRails.flatMap(part=>{
  const style=part.rail?.bridgeStyle
  return style?[[part.id,style] as const]:[]
}))
export function bridgeStyleFor(part:Part):BridgeStyle|undefined {
  return part.rail?.bridgeStyle??(part.manufacturer==='TOMIX'?catalogStyles.get(part.id):undefined)
}

export function bridgeDrawing(tracks:Line[],trackWidth:number,style:BridgeStyle) {
  if(tracks.length!==2)return
  const [a,b]=tracks
  const delta=sub(b.a,a.a),along=sub(a.b,a.a)
  const span=distance(a.a,a.b),spacing=distance(a.a,b.a)
  if(!span||!spacing||distance(delta,sub(b.b,a.b))>1e-6||
    Math.abs(along.x*delta.x+along.y*delta.y)>span*spacing*1e-6)return
  const above=scale(delta,1/spacing)
  const deck=line(add(a.a,scale(delta,.5)),add(a.b,scale(delta,.5)))
  const band=style==='concrete'?3:5
  const width=spacing+trackWidth+band*2
  const side=(offset:number)=>line(add(deck.a,scale(above,offset)),add(deck.b,scale(above,offset)))
  const edge=[side(-width/2+.6),side(width/2-.6)]
  const detail:Line[]=[]
  if(style!=='concrete'){
    const count=Math.max(4,Math.min(32,Math.round(span/(style==='bowstring'?40:30))))
    const inset=Math.min(1/span,.1)
    for(const sign of [-1,1]){
      const inner=side(sign*(width/2-band)),outer=side(sign*(width/2-.6))
      detail.push(inner)
      for(let i=0;i<count;i++){
        const from=i%2?outer:inner,to=i%2?inner:outer
        const start=inset+(1-2*inset)*i/count,end=inset+(1-2*inset)*(i+1)/count
        detail.push(line(add(from.a,scale(along,start)),add(to.a,scale(along,end))))
      }
    }
  }
  return {style,deck,width,edge,detail}
}
