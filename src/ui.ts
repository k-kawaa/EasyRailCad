export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text='') {
  const node=document.createElement(tag)
  node.textContent=text
  return node
}
export function button(text: string, action: () => void) {
  const node=element('button',text)
  node.type='button';node.onclick=action
  return node
}
const icons = {
  newFile:'M13 2H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V5z M12 2v4h4 M7 12h6m-3-3v6',
  open:'M2 6V4h6l2 2h8v3 M2 6v11h14l3-8H5l-3 8',
  save:'M3 2h12l3 3v13H2V3a1 1 0 0 1 1-1z M6 2v5h8V2 M6 18v-7h8v7',
  undo:'M8 4 3 9l5 5 M3 9h9a5 5 0 0 1 5 5v2',
  redo:'m12 4 5 5-5 5 M17 9H8a5 5 0 0 0-5 5v2',
  check:'m3 10 5 5L17 5',
  cancel:'m5 5 10 10 M15 5 5 15',
  fit:'M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4 M7 7h6v6H7z',
  reverse:'M10 2v16 M7 4C7 9 5 12 2 14 M13 4c0 5 2 8 5 10 M2 10v4h4 M18 10v4h-4',
  grid:'M3 3h14v14H3z M3 8h14m-14 4h14M8 3v14m4-14v14',
} as const
type Icon = keyof typeof icons
export function decorateButton(node: HTMLButtonElement, icon: Icon, showLabel=false) {
  const label=node.textContent??''
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 20 20')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('fill','none')
  svg.setAttribute('stroke','currentColor')
  svg.setAttribute('stroke-width','1.55')
  svg.setAttribute('stroke-linejoin','round')
  svg.setAttribute('stroke-linecap','round')
  const path=document.createElementNS(svg.namespaceURI,'path')
  path.setAttribute('d',icons[icon])
  svg.append(path)
  node.classList.add('icon-button')
  node.setAttribute('aria-label',label)
  node.title=label
  node.replaceChildren(svg)
  if(showLabel)node.append(element('span',label))
  return node
}
export function input(type: string,value: string|number) {
  const node=element('input')
  node.type=type;node.value=String(value)
  if (type==='number') node.step='any'
  return node
}
export function field(label: string,node: HTMLElement) {
  const wrapper=element('label',label+' ')
  wrapper.append(node)
  return wrapper
}
export function choices<T extends string>(options: readonly (readonly [T,string])[], selected?: T) {
  const node=element('select')
  for (const [value,label] of options) node.add(new Option(label,value))
  if (selected!==undefined) node.value=selected
  return node
}
export function numeric(node: HTMLInputElement) {
  const value=node.valueAsNumber
  if (!Number.isFinite(value) || Math.abs(value)>1e12) throw new Error('有効な数値を入力してください')
  return value
}
export function dialog(title: string, content: HTMLElement[], apply: () => void | Promise<void>, action='確定') {
  const panel=element('dialog'), error=element('p'), controls=element('div')
  controls.className='compact';error.setAttribute('role','alert')
  const confirm=button(action,async()=>{
    confirm.disabled=true
    try { await apply(); panel.close() }
    catch(cause) { error.textContent=cause instanceof Error?cause.message:String(cause) }
    finally { confirm.disabled=false }
  })
  controls.append(confirm,button('キャンセル',()=>panel.close()))
  panel.append(element('h2',title),...content,error,controls)
  panel.addEventListener('close',()=>panel.remove(),{once:true})
  document.body.append(panel);panel.showModal()
  return panel
}

