import { View, boundsOf, place } from './geometry.ts'
import { fit, paint, paintTrack, trackBounds, trackDrawing } from './canvas.ts'
import { emptyLibrary, origin, primitives, uid, type Entity, type Library, type Part } from './model.ts'
import { parseLibrary, parsePart } from './validation.ts'
import { jsonDownload, read, selectJson, write } from './storage.ts'
import { button, choices, decorateButton, dialog, element, field, input, numeric } from './ui.ts'
import { openRailEditor } from './rail-editor.ts'
import { standardBoards, standardFurniture } from './standard-furniture.ts'
import testData from '../data/rails/test.json' with { type: 'json' }
import tomixData from '../data/rails/tomix.json' with { type: 'json' }

const standardRails=[...tomixData,...testData].map(value=>parsePart(value))
const standard=[...standardRails,...standardBoards,...standardFurniture]
const isTest=(part:Part)=>part.rail?.source.state==='test'
const tomixStandard=standard.find(part=>part.manufacturer==='TOMIX')?.rail?.ports[0]?.standard
const sources=[['standard','標準部品','rail'],['mine','マイライブラリ','library'],
  ['favorites','お気に入り','star'],['test','試験用','test']] as const
type Source=typeof sources[number][0]
const categoryOrder=['直線','曲線','分岐','交差','複線']
const compareCategory=(a:string,b:string)=>{
  const rank=(value:string)=>(categoryOrder.indexOf(value)+1||categoryOrder.length+1)
  return rank(a)-rank(b)||a.localeCompare(b,'ja')
}
const groupName=(part:Part)=>part.category||'その他'
export class PartLibrary {
  private data=emptyLibrary()
  private search=input('search','')
  private category=choices([['','すべて']])
  private list=element('div')
  private tabs=element('div')
  private controls=element('div')
  private source:Source='standard'
  private expanded=new Map<Source,Set<string>>()
  private thumbnails=new WeakMap<Part,HTMLCanvasElement>()
  private selected?:string
  private pending=false
  constructor(private panel:HTMLElement,private placePart:(part:Part,preferredLayer?:string)=>void,
    private selection:()=>Entity[],private report:(message:string)=>void) {
    this.search.placeholder='型番・名称で検索'
    this.search.setAttribute('aria-label','部品検索')
    this.search.oninput=()=>this.render(true)
    this.category.setAttribute('aria-label','カテゴリ')
    this.category.onchange=()=>this.render(true)
    const header=element('div')
    header.className='library-header'
    this.tabs.className='library-tabs'
    this.tabs.setAttribute('role','group')
    this.tabs.setAttribute('aria-label','ライブラリの切替')
    this.controls.className='panel-tools library-controls'
    this.controls.setAttribute('role','group')
    this.controls.setAttribute('aria-label','マイライブラリの操作')
    this.list.className='library-list'
    this.controls.append(decorateButton(button('部品登録',()=>this.registerSelection()),'add',true),
      decorateButton(button('JSON読込',()=>void this.import()),'import'),
      decorateButton(button('一括書出',()=>this.export()),'export'))
    const filters=element('div')
    filters.className='library-filters'
    filters.append(this.search,this.category)
    const note=element('p','幅が未確認の外形は模式表示')
    note.className='library-note'
    header.append(element('h2','部品ライブラリ'),this.tabs,filters,this.controls,note)
    panel.append(header,this.list)
    this.render()
  }
  async initialize() {
    try { const value=await read('library');if(value!==undefined)this.data=parseLibrary(value);this.render() }
    catch(error){this.fail(error)}
  }
  clearSelection() {
    this.selected=undefined
    this.list.querySelector('.part.is-selected')?.classList.remove('is-selected')
  }
  registerSelection() {
    const selected=this.selection()
    const canRegister=selected.length>0&&!selected.some(entity=>entity.part?.rail)
    const kind=choices([['drawing','図面の選択から登録'],['rail','自作レールを作成']],canRegister?'drawing':'rail')
    kind.options[0].disabled=!canRegister
    const help=element('p',canRegister?'どちらもマイライブラリに保存されます。':
      '家具などを登録するには、先に図面で一般図形を選択してください。')
    const panel=dialog('マイライブラリに登録',[field('登録する部品',kind),help],()=>{
      panel.addEventListener('close',()=>{
        if(kind.value==='rail')this.railDialog()
        else this.edit()
      },{once:true})
    },'次へ')
  }
  private activate(part:Part) {
    const preferredLayer=standardBoards.includes(part)?'board':standardFurniture.includes(part)?'furniture':undefined
    this.placePart(part,preferredLayer)
    this.selected=this.source+':'+part.id
    Array.from(this.list.querySelectorAll<HTMLButtonElement>('.part'))
      .find(button=>button.dataset.part===this.selected)?.classList.add('is-selected')
  }
  private fail(error:unknown){this.report(error instanceof Error?error.message:String(error))}
  private async update(data: Library) {
    if(this.pending)throw new Error('ライブラリを保存中です')
    this.pending=true
    try { await write('library',data);this.data=data;this.render() }
    finally{this.pending=false}
  }
  private export(part?:Part) {
    jsonDownload(part?`${part.name}.railcad-library.json`:'my-library.railcad-library.json',
      part?{...emptyLibrary(),parts:[part]}:this.data)
  }
  private async import() {
    try {
      const raw=await selectJson()
      if(raw===undefined)return
      const imported=parseLibrary(raw)
      const collision=imported.parts.some(p=>this.data.parts.some(q=>q.id===p.id&&JSON.stringify(q)!==JSON.stringify(p)))
      const policy=choices([['copy','別部品として追加'],['replace','内容を更新'],['skip','衝突項目をスキップ']] as const)
      const apply=async()=>{
        const parts=[...this.data.parts]
        for(const part of imported.parts){
          const index=parts.findIndex(p=>p.id===part.id)
          if(index<0)parts.push(part)
          else if(JSON.stringify(parts[index])!==JSON.stringify(part)){
            if(policy.value==='copy')parts.push({...part,id:uid(),revision:1})
            if(policy.value==='replace')parts[index]={...part,revision:Math.max(part.revision,parts[index].revision+1)}
          }
        }
        const known=new Set(standard.filter(p=>!isTest(p)).map(p=>p.id))
        const favorites=[...new Set([...this.data.favorites,...imported.favorites.filter(id=>known.has(id))])]
        await this.update({...this.data,parts,favorites})
      }
      if(collision)dialog('部品IDが重複しています',[field('異なる内容の扱い',policy)],apply)
      else await apply()
    } catch(error){this.fail(error)}
  }
  private render(resetScroll=false) {
    this.tabs.replaceChildren(...sources.map(([source,label,icon])=>{
      const tab=decorateButton(button(label,()=>{
        this.source=source
        this.category.value=''
        this.render(true)
        this.tabs.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
      }),icon,true)
      tab.setAttribute('aria-pressed',String(source===this.source))
      return tab
    }))
    this.controls.hidden=this.source!=='mine'
    const parts=this.source==='mine'?this.data.parts:this.source==='test'?standard.filter(isTest):
      standard.filter(p=>!isTest(p)&&(this.source!=='favorites'||this.data.favorites.includes(p.id)))
    const value=this.category.value
    const categories=[...new Set(parts.map(groupName))].sort(compareCategory)
    this.category.replaceChildren(new Option('全カテゴリ',''),...categories.map(c=>new Option(c,c)))
    this.category.value=categories.includes(value)?value:''
    this.list.replaceChildren()
    if(resetScroll)this.list.scrollTop=0
    const normalize=(text:string)=>text.normalize('NFKC').toLocaleLowerCase()
    const query=normalize(this.search.value).trim().split(/\s+/).filter(Boolean)
    const visible=parts.filter(part=>(!this.category.value||groupName(part)===this.category.value) &&
      query.every(term=>normalize([part.name,part.model,part.manufacturer,groupName(part)].join(' ')).includes(term)))
    if(!visible.length){
      const message=element('p',this.source==='favorites'&&!parts.length?'お気に入りの部品はありません':'該当する部品はありません')
      message.className='library-empty'
      this.list.append(message)
      return
    }
    if(!this.expanded.has(this.source))this.expanded.set(this.source,new Set(categories.slice(0,1)))
    const expanded=this.expanded.get(this.source)!
    const filtered=!!(query.length||this.category.value)
    for(const category of categories){
      const group=visible.filter(part=>groupName(part)===category)
      if(!group.length)continue
      const section=element('details'), summary=element('summary',category), rows=element('div')
      section.className='part-category'
      const count=element('span',String(group.length))
      count.className='part-count'
      summary.append(count)
      section.open=filtered||expanded.has(category)
      const renderRows=()=>{
        if(section.open&&!rows.childElementCount)rows.append(...group.map(part=>this.renderPart(part)))
      }
      section.ontoggle=()=>{
        if(!filtered){
          if(section.open)expanded.add(category)
          else expanded.delete(category)
        }
        renderRows()
      }
      renderRows()
      section.append(summary,rows)
      this.list.append(section)
    }
  }
  private thumbnail(part:Part) {
    const cached=this.thumbnails.get(part)
    if(cached)return cached
    const thumbnail=element('canvas'), width=86, height=42, dpr=Math.min(2,devicePixelRatio||1)
    thumbnail.setAttribute('aria-hidden','true')
    thumbnail.width=Math.round(width*dpr);thumbnail.height=Math.round(height*dpr)
    const view=new View(), ctx=thumbnail.getContext('2d')
    const track=part.rail?trackDrawing(part.geometry,part.rail.gauge,part.rail.envelope?.width):undefined
    const bounds=track?trackBounds(track):boundsOf(part.geometry)
    if(bounds&&ctx){
      ctx.scale(dpr,dpr)
      fit(view,bounds,width,height,3)
      if(track)paintTrack(ctx,view,track,undefined,true)
      else paint(ctx,view,part.geometry,'#b6cbd8')
    }
    this.thumbnails.set(part,thumbnail)
    return thumbnail
  }
  private renderPart(part:Part) {
    const row=element('div'), label=element('span'), primary=part.model||part.name
    row.className='part-row'
    label.className='part-label'
    label.append(element('strong',primary))
    const description=part.model?part.name.replace(part.model,'').trim():''
    if(description&&description!==primary)label.append(element('small',description))
    const key=this.source+':'+part.id
    const place=button('',()=>this.activate(part))
    place.dataset.part=key
    place.className=key===this.selected?'part is-selected':'part'
    place.setAttribute('aria-label',part.name+' を配置')
    place.append(this.thumbnail(part),label)
    row.append(place)
    if(!isTest(part)){
      const actions=decorateButton(button('詳細と操作',()=>this.partActions(part)),'more')
      actions.classList.add('part-actions')
      actions.setAttribute('aria-label',part.name+' の詳細と操作')
      if(this.data.favorites.includes(part.id))actions.classList.add('is-favorite')
      row.append(actions)
    }
    return row
  }
  private partActions(part:Part) {
    const controls=element('div')
    controls.className='compact'
    let panel:HTMLDialogElement
    const action=(label:string,execute:()=>void)=>button(label,()=>{panel.close();execute()})
    if(this.source==='mine'){
          controls.append(action('編集',()=>part.rail?this.railDialog(part):this.edit(part)),
            action('複製',()=>void this.update({...this.data,parts:[...this.data.parts,
              {...part,id:uid(),revision:1,name:part.name+' コピー'}]}).catch(error=>this.fail(error))),
            action('個別書出',()=>this.export(part)),action('削除',()=>{
              if(window.confirm(`「${part.name}」をライブラリから削除しますか？`))
                void this.update({...this.data,parts:this.data.parts.filter(p=>p.id!==part.id)}).catch(error=>this.fail(error))
            }))
        } else {
          const favorite=this.data.favorites.includes(part.id)
          controls.append(action(favorite?'お気に入り解除':'お気に入りに追加',()=>{
            const favorites=favorite?this.data.favorites.filter(id=>id!==part.id):[...this.data.favorites,part.id]
            void this.update({...this.data,favorites}).catch(error=>this.fail(error))
          }),action('自作に複製',()=>{
            const copy={...part,id:uid(),revision:0}
            if(part.rail)this.railDialog(copy)
            else this.edit(copy)
          }))
        }
    const source=part.rail?.source
    const width=part.rail?.envelope?.width
    const details=element('p',[part.manufacturer,part.model,part.category,part.rail?`軌間 ${part.rail.gauge} mm`:'',
      width?`外形幅 ${width} mm`:''].filter(Boolean).join(' · '))
    const evidence=source?.evidence?[element('p',[source.file&&`${source.file} p.${source.page}`,
      source.evidence].filter(Boolean).join(' · '))]:[]
    const description=!part.rail&&part.description?[element('p',part.description)]:[]
    panel=dialog(part.name,[details,...description,...evidence,controls],()=>this.activate(part),'配置')
  }
  private async save(part:Part) {
    const value=parsePart(part,true)
    const parts=this.data.parts.some(p=>p.id===part.id)?this.data.parts.map(p=>p.id===part.id?value:p):[...this.data.parts,value]
    await this.update({...this.data,parts})
    this.source='mine';this.category.value='';this.search.value=''
    const expanded=this.expanded.get('mine')??new Set<string>()
    expanded.add(groupName(value))
    this.expanded.set('mine',expanded)
    this.render(true)
    this.report(`「${value.name}」をマイライブラリに保存しました`)
  }
  private edit(existing?:Part) {
    const selected=this.selection()
    if(!existing && (!selected.length||selected.some(e=>e.part?.rail))){
      this.report('一般図形または一般部品を選択してください');return
    }
    const name=input('text',existing?.name??''), category=input('text',existing?.category??'一般部品')
    const model=input('text',existing?.model??''), description=input('text',existing?.description??'')
    const bounds=boundsOf(selected.flatMap(primitives))
    const x=input('number',bounds?.min.x??0), y=input('number',bounds?.min.y??0)
    const fields=[field('名前',name),field('カテゴリ',category),field('型番',model),field('説明',description)]
    if(!existing)fields.push(field('基準点 X (mm)',x),field('基準点 Y (mm)',y))
    const title=existing?.revision===0?'標準部品を複製':existing?'一般部品を編集':'選択した図形を登録'
    dialog(`マイライブラリ · ${title}`,fields,async()=>{
      await this.save({id:existing?.id??uid(),revision:(existing?.revision??0)+1,
        name:name.value.trim(),category:category.value,manufacturer:'',model:model.value,description:description.value,
        geometry:existing?.geometry??selected.flatMap(primitives).map(p=>place(p,{...origin,x:-numeric(x),y:-numeric(y)}))})
    },'マイライブラリに保存')
  }
  private railDialog(existing?:Part) {
    openRailEditor(existing,tomixStandard,value=>this.save({
      ...value,id:existing?.id??uid(),revision:(existing?.revision??0)+1,manufacturer:'',
    }))
  }
}

