import { gradePercent, inspectElevation, orderedHighTrack, pierDefinition, pierSequence, planDoubleSupports, singleTrack, slopePiers, supportsPcPiers, tomixPiers, validElevation } from './elevation.ts'
import { doubleHighTrack, type Entity, type Project, type RailElevation } from './model.ts'
import { positionTolerance } from './rails.ts'
import { button, choices, dialog, element, field, input, numeric } from './ui.ts'

const mm=(value:number)=>Number(value.toFixed(2))
const basis='高さの基準は高架橋の取付面です。車両が通れる空間は、橋桁の下面と車両の高さを別途確認してください。'
type Apply=(changes:Map<string,RailElevation>)=>void

export function elevationDescription(entity:Entity) {
  const {start,end}=entity.elevation??{start:0,end:0}
  return start===end?`高さ ${mm(start)} mm`:`高さ ${mm(start)} → ${mm(end)} mm · 勾配 ${Math.abs(gradePercent(entity)).toFixed(2)}%`
}

export function editElevation(items:Entity[],apply:Apply) {
  if(!items.length)throw new Error('高さを設定するレールを選択してください')
  const entity=items.length===1?items[0]:undefined
  const sections:HTMLElement[]=[]
  const ports=entity?.part?.rail?.ports??[]
  const sloped=entity&&singleTrack(entity)
  const double=doubleHighTrack(entity?.part)
  const elevation=entity?.elevation
  function endFields(label:string,value:number,pier?:string) {
    const height=input('number',value)
    height.min='0'
    sections.push(field(label+' (mm)',height))
    if(!entity||!supportsPcPiers(entity))return ()=>({height:numeric(height),pier:undefined})
    const support=choices([['','指定なし'],...tomixPiers.map(item=>
      [item.id,`${item.name} · 本体 ${item.body} mm / 取付面 ${item.height} mm`] as const)],pier??'')
    const update=()=>{
      const selected=pierDefinition(support.value)
      height.readOnly=!!selected
      if(selected)height.value=String(selected.height)
    }
    support.onchange=update
    update()
    sections.push(field(label+'の橋脚',support))
    return ()=>({height:numeric(height),pier:support.value||undefined})
  }
  const start=endFields(double?'始端の高さ':sloped?`${ports[0].id}端の高さ`:'高さ',elevation?.start??0,elevation?.startPier)
  const end=double||sloped?endFields(double?'終端の高さ':`${ports[1].id}端の高さ`,elevation?.end??0,elevation?.endPier):start
  sections.push(element('p',basis))
  dialog('高さ・橋脚',sections,()=>{
    const a=start(),b=end()
    const value={start:a.height,end:b.height,startPier:a.pier,endPier:b.pier,supportPlan:elevation?.supportPlan}
    if(items.some(item=>!validElevation(item,value)))
      throw new Error('高さには0以上を入力してください。水平用の橋脚は高さが一定の区間に使用してください。')
    apply(new Map(items.map(item=>[item.id,value])))
  })
}

export function assignPierSequence(project:Project,items:Entity[],apply:Apply) {
  const {chain,ends,double}=orderedHighTrack(project,items)
  const heights=slopePiers.map((pier,index)=>[String(index+1),`${pier.id}（${pier.height} mm）`] as const)
  const first=choices(heights,'1')
  const target=choices(heights,String(Math.min(chain.length+1,slopePiers.length)))
  const mode=choices([['p','P番号'],['mm','mmで指定']],'p')
  const startMm=input('number',0),targetMm=input('number',Math.min(chain.length*5,50))
  const rise=input('number',5)
  const direction=choices(ends.map((end,index)=>[String(index),
    `X ${mm(end.at.x)} / Y ${mm(end.at.y)} の ${end.id}端から高くする`] as const))
  const preview=element('p')
  preview.setAttribute('aria-live','polite')
  const plan=()=>double&&mode.value==='mm'?
    planDoubleSupports(chain,numeric(startMm),numeric(targetMm),numeric(rise),direction.value==='1'):
    pierSequence(chain,Number(first.value),Number(target.value),direction.value==='1')
  const update=()=>{
    try {
      const changes=plan()
      const grade=chain.reduce((max,{entity})=>Math.max(max,Math.abs(gradePercent({...entity,elevation:changes.get(entity.id)}))),0)
      const rising=[...changes.values()].filter(value=>value.start!==value.end).length
      const summary=double?'橋脚位置と必要高さを継ぎ目に表示':`橋脚 ${chain.length+1}か所`
      preview.textContent=`${summary} · 勾配 ${rising}本 · 水平 ${chain.length-rising}本 · 最大勾配 ${grade.toFixed(2)}%`
    }catch(error){preview.textContent=String(error instanceof Error?error.message:error)}
  }
  first.onchange=target.onchange=update
  startMm.oninput=targetMm.oninput=rise.oninput=direction.onchange=update
  const presetFields=element('div'),numericFields=element('div')
  presetFields.append(field('開始のP番号',first),field('目標のP番号',target))
  numericFields.append(field('開始高さ (mm)',startMm),field('目標高さ (mm)',targetMm),field('継ぎ目ごとの上り幅 (mm)',rise))
  const fields=double?[field('高さの指定方法',mode),presetFields,numericFields]:[presetFields]
  fields.push(field('開始端',direction))
  const updateMode=()=>{
    const numericMode=double&&mode.value==='mm'
    presetFields.hidden=numericMode
    numericFields.hidden=!numericMode
    update()
  }
  mode.onchange=updateMode
  updateMode()
  dialog('橋脚を自動配置',[...fields,preview,element('p',double?
    'P番号を指定すると、直線・曲線とも継ぎ目ごとに1段上がります。目標以降は水平です。地上からの計画など、任意の高さはmmで指定できます。':
    '取付面の高さを継ぎ目ごとに5 mmずつ上げ、目標に達した先は水平にします。地上からの立ち上がりにはTOMIX 3020のステップが必要です。')],
    ()=>apply(plan()))
}

export function showElevationCheck(project:Project) {
  const {overlaps,joints}=inspectElevation(project)
  const panel=element('dialog'),list=element('ul')
  for(const crossing of overlaps){
    const {a,b,at,heightA,heightB}=crossing
    const gap=Math.abs(heightA-heightB)
    list.append(element('li',`X ${mm(at.x)} / Y ${mm(at.y)} · ${a.part!.model} ${mm(heightA)} mm / ${b.part!.model} ${mm(heightB)} mm · ${gap<=positionTolerance?'同じ高さで交差':`高さの差 ${mm(gap)} mm`}`))
  }
  for(const {first,second} of joints)list.append(element('li',
    `継ぎ目の段差 ${mm(Math.abs(first.height-second.height))} mm · X ${mm(first.at.x)} / Y ${mm(first.at.y)}`))
  panel.append(element('h2','立体交差チェック'),element('p',`中心線の交差 ${overlaps.length}件 · 継ぎ目の段差 ${joints.length}件（表示中のレイヤー）`),
    list,element('p',basis),button('閉じる',()=>panel.close()))
  panel.addEventListener('close',()=>panel.remove(),{once:true})
  document.body.append(panel);panel.showModal()
}
