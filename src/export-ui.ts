import { View, type Bounds } from './geometry.ts'
import { fit, paint } from './canvas.ts'
import { csv, exportItems, exportLineWidth, inBounds, limits, orientedPaper, paperBounds, PaperOverflow,
  partCounts, svg } from './export.ts'
import { type Project } from './model.ts'
import { download } from './storage.ts'
import { button, choices, dialog, element, field, input, numeric } from './ui.ts'

const sizes:Record<string,[number,number]>={'A4':[210,297],'A3':[297,420],'A2':[420,594],
  'A1':[594,841],'A0':[841,1189]}
export function exportDialog(project:Project,selection:Set<string>) {
  const mode=choices([['pdf','PDF'],['svg','SVG'],['csv','部品表 CSV']])
  const range=choices([['all','表示レイヤー全体'],['selected','選択範囲'],['rect','指定矩形']])
  const note=input('checkbox',''), labels=input('checkbox',''), marks=input('checkbox',''), joints=input('checkbox','')
  note.checked=true;labels.checked=true;joints.checked=true
  const paper=choices([...Object.keys(sizes).map(k=>[k,k] as [string,string]),['custom','任意']])
  const orientation=choices([['auto','自動'],['portrait','縦'],['landscape','横']] as const)
  const scaleMode=choices([['fit','用紙に合わせる'],['fixed','縮尺を指定']])
  const width=input('number',210),height=input('number',297),margin=input('number',10),scale=input('number',1)
  const font=input('file','');font.accept='.ttf,font/ttf'
  const coords=[0,0,100,100].map(v=>input('number',v))
  const preview=element('canvas'), info=element('p')
  preview.width=700;preview.height=350;preview.style.width='100%'
  const fitButton=button('用紙に合わせる',()=>{scaleMode.value='fit';render()})
  info.setAttribute('aria-live','polite')
  function options(){
    const items=exportItems(project,range.value==='selected'?selection:undefined,note.checked,labels.checked,joints.checked)
    const rectangle:Bounds|undefined=range.value==='rect'?{
      min:{x:numeric(coords[0]),y:numeric(coords[1])},max:{x:numeric(coords[2]),y:numeric(coords[3])}}:undefined
    if(rectangle && (rectangle.min.x>=rectangle.max.x||rectangle.min.y>=rectangle.max.y))
      throw new Error('指定矩形は最小座標より最大座標を大きくしてください')
    const bounds=rectangle??limits(items)
    return {bounds,items:rectangle?inBounds(items,bounds):items}
  }
  function paperPlan(bounds:Bounds){
    const [w,h]=paper.value==='custom'?[numeric(width),numeric(height)]:sizes[paper.value]
    const fixed=scaleMode.value==='fixed'
    const denominator=fixed?numeric(scale):0
    if(fixed&&denominator<=0)throw new Error('縮尺分母には正の値を入力してください')
    return orientedPaper(bounds,w,h,numeric(margin),denominator,
      orientation.value as 'auto'|'portrait'|'landscape')
  }
  function render(){
    const ctx=preview.getContext('2d')!, view=new View()
    const isPdf=mode.value==='pdf', isGeometry=mode.value!=='csv'
    for(const node of geometryFields)node.hidden=!isGeometry
    for(const node of coordinateFields)node.hidden=!isGeometry||range.value!=='rect'
    for(const node of paperFields)node.hidden=!isPdf
    for(const node of customFields)node.hidden=!isPdf||paper.value!=='custom'
    scaleField.hidden=!isPdf||scaleMode.value!=='fixed'
    preview.hidden=!isGeometry
    fitButton.hidden=true
    ctx.fillStyle=isPdf?'#e4eaf0':'#fff';ctx.fillRect(0,0,preview.width,preview.height)
    try{
      if(mode.value==='csv'){info.textContent='図面全体の部品を製品別に集計します';return}
      const {bounds,items}=options()
      if(isPdf){
        const p=paperPlan(bounds),page=paperBounds(p)
        view.zoom=Math.min((preview.width-12)/(p.width*p.denominator),(preview.height-12)/(p.height*p.denominator))
        view.x=preview.width/2-(bounds.min.x+bounds.max.x)*view.zoom/2
        view.y=preview.height/2+(bounds.min.y+bounds.max.y)*view.zoom/2
        const a=view.screen(page.min),b=view.screen(page.max)
        ctx.fillStyle='#fff';ctx.fillRect(a.x,b.y,b.x-a.x,a.y-b.y)
        const edge=p.margin*p.denominator*view.zoom
        ctx.strokeStyle='#d1dbe4';ctx.strokeRect(a.x+edge,b.y+edge,b.x-a.x-edge*2,a.y-b.y-edge*2)
        info.textContent=`${p.width} × ${p.height} mm · ${scaleMode.value==='fit'?'自動縮尺 ':''}1:${Number(p.denominator.toPrecision(6))}。印刷時は実際のサイズ（100%）を指定してください。`
      } else {
        fit(view,bounds,preview.width,preview.height)
        info.textContent='モデル単位 mm のベクター SVG'
      }
      const a=view.screen(bounds.min),b=view.screen(bounds.max)
      ctx.save()
      ctx.beginPath();ctx.rect(a.x-1,b.y-1,b.x-a.x+2,a.y-b.y+2);ctx.clip()
      for(const item of items){
        ctx.lineWidth=(item.width??exportLineWidth)*view.zoom
        paint(ctx,view,[item.shape],item.color)
      }
      ctx.restore()
    }catch(error){
      info.textContent=error instanceof Error?error.message:String(error)
      fitButton.hidden=!(error instanceof PaperOverflow)
    }
  }
  const coordinateFields=coords.map((c,i)=>field(['最小 X','最小 Y','最大 X','最大 Y'][i],c))
  const rangeField=field('出力範囲',range)
  const geometryFields=[rangeField,field('寸法・注記',note),field('レールの型番',labels),field('レールの継ぎ目',joints)]
  const paperFields=[field('用紙',paper),field('方向',orientation),field('余白 (mm)',margin),
    field('縮尺',scaleMode),field('用紙上の50 mm検証線',marks),
    field('PDFの日本語用フォント（埋め込み可能な .ttf）',font)]
  const customFields=[field('任意幅 (mm)',width),field('任意高さ (mm)',height)]
  const scaleField=field('縮尺分母',scale)
  const fields=[field('形式',mode),rangeField,...coordinateFields,...geometryFields.slice(1),
    ...paperFields.slice(0,2),...customFields,...paperFields.slice(2,4),scaleField,...paperFields.slice(4)]
  const panel=dialog('図面出力',[...fields,preview,info,fitButton],async()=>{
    if(mode.value==='csv'){download(project.name+'.csv',csv(project),'text/csv;charset=utf-8');return}
    const {bounds,items}=options()
    if(mode.value==='svg'){download(project.name+'.svg',svg(items,bounds),'image/svg+xml');return}
    const p=paperPlan(bounds)
    const {pdf}=await import('./pdf.ts')
    const file=font.files?.[0]
    if(file && file.size>24*1024*1024)throw new Error('フォントは24 MiB以下を選択してください')
    download(project.name+'.pdf',pdf(items,p,marks.checked,await file?.arrayBuffer()),'application/pdf')
  },'ダウンロード')
  panel.addEventListener('input',render)
  render()
}

export function partsDialog(project:Project) {
  const filter=choices([['rails','レールのみ'],['all','すべての部品']])
  const summary=element('p'), container=element('div')
  container.className='parts-table'
  function render(){
    const rows=partCounts(project,filter.value==='rails')
    summary.textContent=`${rows.length}種類 · 合計 ${rows.reduce((sum,row)=>sum+row.count,0)}${filter.value==='rails'?'本':'点'}`
    const table=element('table')
    const head=table.createTHead().insertRow()
    for(const label of ['メーカー','型番','部品名','数量','区分'])head.append(element('th',label))
    const body=table.createTBody()
    for(const {manufacturer,model,name,count,kind} of rows){
      const row=body.insertRow()
      for(const value of [manufacturer,model,name,String(count),kind])row.append(element('td',value))
    }
    container.replaceChildren(rows.length?table:element('p','配置済みの部品がありません。'))
  }
  filter.onchange=render
  render()
  dialog('部品表',[field('集計対象',filter),summary,container],()=>{
    download(project.name+'.csv',csv(project,filter.value==='rails'),'text/csv;charset=utf-8')
  },'CSVを保存')
}

