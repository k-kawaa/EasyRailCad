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
  saveAs:'M10 18H2V3a1 1 0 0 1 1-1h12l3 3v4 M6 2v5h8V2 M6 18v-7h4 M11 16l5-5 2 2-5 5h-2z',
  export:'M10 2v10 m-4-4 4 4 4-4 M3 11v6h14v-6',
  parts:'M3 3h14v14H3z M3 7h14 M3 12h14 M8 7v10',
  undo:'M8 4 3 9l5 5 M3 9h9a5 5 0 0 1 5 5v2',
  redo:'m12 4 5 5-5 5 M17 9H8a5 5 0 0 0-5 5v2',
  check:'m3 10 5 5L17 5',
  cancel:'m5 5 10 10 M15 5 5 15',
  fit:'M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4 M7 7h6v6H7z',
  fitSelection:'M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4 M10 7l3 3-3 3-3-3z',
  reverse:'M10 2v16 M7 4C7 9 5 12 2 14 M13 4c0 5 2 8 5 10 M2 10v4h4 M18 10v4h-4',
  grid:'M3 3h14v14H3z M3 8h14m-14 4h14M8 3v14m4-14v14',
  text:'M3 6V3h14v3 M10 3v14m-3 0h6',
  coordinates:'M4 3v13h13 M11 13l5-5 M12 8h4v4 M3 7h3M3 11h3M9 15v3M13 15v3',
  snap:'M4 3h3v7a3 3 0 0 0 6 0V3h3v7a6 6 0 1 1-12 0z M4 6h3m6 0h3',
  options:'M3 5h14M3 10h14M3 15h14 M7 3v4m6 1v4m-5 1v4',
  align:'M10 2v2m0 3v2m0 3v2m0 3v1 M3 7h5v6H3z M12 5h5v10h-5z',
  orthogonal:'M4 3v13h13 M4 11h5v5',
  seams:'M2 7h6m4 0h6M2 13h6m4 0h6 M10 4v12',
  endpoints:'M4 10h12 M2 8h4v4H2z M14 8h4v4h-4z',
  trackCheck:'M3 4h14M3 10h8M6 2v10M14 2v6 M14 10l4 7h-8z M14 13v1m0 1.5v.1',
  elevation:'M2 16h16M6 14V5m-3 3 3-3 3 3M12 12h6m-6-4h6m-6-4h6',
  piers:'M2 13 18 4M4 12v5m6-8v8m6-12v12M2 17h16',
  crossing:'M2 14h16M6 17V8m8 9V8M2 10l16-6',
  library:'M2 4h16v12H2z M7 4v12 M4 7h1m-1 3h1m-1 3h1',
  properties:'M2 4h16v12H2z M12 4v12 M14 7h2m-2 3h2m-2 3h2',
  move:'M10 2v16M2 10h16 M7 5l3-3 3 3m-6 10 3 3 3-3M5 7l-3 3 3 3m10-6 3 3-3 3',
  copy:'M7 7h10v10H7z M4 13H3V3h10v1',
  trash:'M3 5h14M5 5l1 12h8l1-12 M8 3h4m-4 5v6m4-6v6',
  group:'M5 5h10v10H5z M2 6V2h4m8 0h4v4m0 8v4h-4m-8 0H2v-4',
  ungroup:'M2 2h7v7H2z M11 11h7v7h-7z',
  add:'M10 3v14M3 10h14',
  edit:'m3 14 11-11 3 3L6 17H3z M12 5l3 3',
  eye:'M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z M12 10a2 2 0 1 0-4 0 2 2 0 0 0 4 0z',
  eyeOff:'m3 3 14 14 M3 9c1-2 3-3 5-4m4 0c4 1 6 5 6 5l-2 2 M13 15c-5 2-9-2-11-5',
  lock:'M4 9h12v8H4z M7 9V6a3 3 0 0 1 6 0v3m-3 3v2',
  unlock:'M4 9h12v8H4z M7 9V6a3 3 0 0 1 6 0m-3 6v2',
  rail:'M6 2v16M14 2v16M3 4h14M3 8h14M3 12h14M3 16h14',
  star:'m10 2 2.3 4.8 5.3.8-3.8 3.7.9 5.2-4.7-2.5-4.7 2.5.9-5.2-3.8-3.7 5.3-.8z',
  test:'M7 2h6m-5 0v6l-5 7a1 1 0 0 0 1 2h12a1 1 0 0 0 1-2l-5-7V2 M6 13h8',
  import:'M10 12V2m-4 4 4-4 4 4 M4 11v6h12v-6',
  more:'M4 10h.2m5.7 0h.2m5.7 0h.2',
  select:'m5 2 11 10-6 .5L8 18z',
  point:'M9.9 10h.2 M10 4V7m0 6v3 M4 10h3m6 0h3',
  line:'M4 16 16 4 M2 16h4M14 4h4',
  polyline:'m3 15 5-9 5 5 4-6',
  rectangle:'M3 5h14v10H3z',
  circle:'M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0z',
  arc:'M4 16A13 13 0 0 1 17 3 M2 16h4M15 3h4',
  dimension:'M4 4v12m12-12v12 M4 10h12 M7 7l-3 3 3 3m6-6 3 3-3 3',
  measure:'m2 13 11-11 5 5L7 18z M6 10l2 2m1-5 2 2m1-5 2 2',
  measureAngle:'M16 16H4L13 4 M9 16a5 5 0 0 0-2-4',
  perpendicular:'M3 16h14M10 4v12m0-4h4v4',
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
  node.dataset.tooltip=label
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

