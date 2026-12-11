import { radians, type Point } from './geometry.ts'
import { exportLineWidth, paperBounds, pointsPerMm, segments, type ExportItem, type Paper } from './export.ts'
import { embeddedFont } from './pdf-font.ts'

const number=(n:number)=>n.toFixed(7).replace(/\.?0+$/,'')||'0'
export function pdf(items:ExportItem[],paper:Paper,scaleMark=false,fontFile?:ArrayBuffer):string {
  const {width,height,margin,denominator,bounds}=paper
  const factor=pointsPerMm/denominator, marginPt=margin*pointsPerMm
  const page=paperBounds(paper)
  const pos=(p:Point)=>`${number((p.x-page.min.x)*factor)} ${number((p.y-page.min.y)*factor)}`
  const spanX=(bounds.max.x-bounds.min.x)*factor,spanY=(bounds.max.y-bounds.min.y)*factor
  const texts=items.flatMap(({shape})=>shape.kind==='text'?[shape.text]:[])
  const font=fontFile&&texts.length?embeddedFont(fontFile,texts):undefined
  if(!font&&texts.some(text=>/[^\x20-\x7e]/.test(text)))
    throw new Error('日本語などを含むPDFには、埋め込み可能な単体TrueTypeフォント（.ttf）を選択してください')
  const lowerLeft={x:bounds.min.x-.4/factor,y:bounds.min.y-.4/factor}
  let stream=`q ${pos(lowerLeft)} ${number(spanX+.8)} ${number(spanY+.8)} re W n 0 J\n`
  let previousColor='',previousWidth=0
  for(const {shape:p,color,width=exportLineWidth} of items){
    if(color!==previousColor){
      const rgb=[1,3,5].map(i=>number(parseInt(color.slice(i,i+2),16)/255)).join(' ')
      stream+=`${rgb} RG ${rgb} rg\n`
      previousColor=color
    }
    if(width!==previousWidth){
      stream+=`${number(width*factor)} w\n`
      previousWidth=width
    }
    switch(p.kind){
      case 'line': stream+=`${pos(p.a)} m ${pos(p.b)} l S\n`;break
      case 'arc': {
        const curves=segments(p)
        stream+=`${pos(curves[0].a)} m ${curves.map(c=>`${pos(c.c)} ${pos(c.d)} ${pos(c.b)} c`).join(' ')} S\n`;break
      }
      case 'point': {
        const [x,y]=pos(p.at).split(' ').map(Number)
        stream+=`${number(x-.4)} ${number(y-.4)} .8 .8 re f\n`;break
      }
      case 'text': {
        const a=radians(p.angle), cos=number(Math.cos(a)),sin=number(Math.sin(a)), neg=number(-Math.sin(a))
        const hex=font?font.encode(p.text):Array.from(p.text,c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('')
        stream+=`BT /JP ${number(p.size*factor)} Tf ${cos} ${sin} ${neg} ${cos} ${pos(p.at)} Tm <${hex}> Tj ET\n`
        break
      }
    }
  }
  stream+='Q\n'
  if(scaleMark){
    if(width-2*margin<50 || margin<5)throw new Error('検証スケールには50 mmの幅と5 mm以上の余白が必要です')
    const x=marginPt,y=pointsPerMm*2
    stream+=`q .5 w ${number(x)} ${number(y)} m ${number(x+50*pointsPerMm)} ${number(y)} l S Q\n`
  }
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(width*pointsPerMm)} ${number(height*pointsPerMm)}] /Resources << /Font << /JP 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    ...(font?.objects??['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']),
  ]
  let doc='%PDF-1.7\n'
  const offsets=[0]
  for(const [index,object] of objects.entries()){
    offsets.push(doc.length)
    doc+=`${index+1} 0 obj\n${object}\nendobj\n`
  }
  const xref=doc.length
  doc+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  for(const offset of offsets.slice(1))doc+=`${String(offset).padStart(10,'0')} 00000 n \n`
  return doc+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

