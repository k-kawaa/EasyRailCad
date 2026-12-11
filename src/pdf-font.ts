const hex4=(value:number)=>value.toString(16).padStart(4,'0')
const bytesHex=(bytes:Uint8Array)=>Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('')
const utf16=(text:string)=>text.split('').map(char=>hex4(char.charCodeAt(0))).join('')
const stream=(data:string,options='')=>`<< /Length ${data.length} ${options} >>\nstream\n${data}\nendstream`

export function embeddedFont(buffer:ArrayBuffer,texts:string[]) {
  const view=new DataView(buffer)
  const u16=(offset:number)=>view.getUint16(offset), u32=(offset:number)=>view.getUint32(offset)
  const i16=(offset:number)=>view.getInt16(offset)
  if(buffer.byteLength<12 || u32(0)!==0x00010000)throw new Error('静的な単体TrueTypeフォント（.ttf）を選択してください')
  const table=new Map<string,{offset:number;length:number}>()
  for(let i=0;i<u16(4);i++){
    const record=12+i*16, name=view.getUint32(record)
    const tag=String.fromCharCode(name>>>24,(name>>>16)&255,(name>>>8)&255,name&255)
    const offset=u32(record+8),length=u32(record+12)
    if(offset+length>buffer.byteLength)throw new Error('フォントのテーブルが破損しています')
    table.set(tag,{offset,length})
  }
  if(table.has('fvar'))throw new Error('可変フォントには対応していません。静的なTrueTypeフォントを選んでください')
  const offset=(tag:string,min:number)=>{
    const ref=table.get(tag)
    if(!ref || ref.length<min)throw new Error(`フォントに ${tag} テーブルがありません`)
    return ref.offset
  }
  if(u16(offset('OS/2',10)+8)&0x0202)throw new Error('このフォントはベクターPDFに埋め込めません')
  const cmap=offset('cmap',4), maps:number[]=[]
  for(let i=0;i<u16(cmap+2);i++){
    const record=cmap+4+i*8, platform=u16(record), encoding=u16(record+2)
    if(platform===0 || platform===3 && (encoding===1 || encoding===10))maps.push(cmap+u32(record+4))
  }
  const map12=maps.find(at=>u16(at)===12), map4=maps.find(at=>u16(at)===4)
  if(map12===undefined && map4===undefined)throw new Error('フォントのUnicode文字表に対応していません')
  function glyph(cp:number) {
    if(map12!==undefined) {
      let left=0,right=u32(map12+12)-1
      while(left<=right){
        const n=Math.floor((left+right)/2), at=map12+16+n*12
        const first=u32(at),last=u32(at+4)
        if(cp<first)right=n-1
        else if(cp>last)left=n+1
        else return u32(at+8)+cp-first
      }
    }
    if(map4!==undefined && cp<=65535){
      const n=u16(map4+6)/2, ends=map4+14, starts=ends+2*n+2, deltas=starts+2*n, ranges=deltas+2*n
      for(let i=0;i<n;i++){
        if(cp>u16(ends+2*i))continue
        const first=u16(starts+2*i)
        if(cp<first)break
        const delta=i16(deltas+2*i), ref=ranges+2*i, range=u16(ref)
        if(!range)return (cp+delta)&65535
        const value=u16(ref+range+2*(cp-first))
        return value?(value+delta)&65535:0
      }
    }
    return 0
  }
  const head=offset('head',44), hhea=offset('hhea',36), glyphCount=u16(offset('maxp',6)+4)
  const metricCount=u16(hhea+34), units=u16(head+18), widths=offset('hmtx',metricCount*4)
  if(!metricCount||!units||!glyphCount)throw new Error('フォントの寸法情報が不正です')
  const metric=(n:number)=>Math.round(n*1000/units)
  const chars=[...new Set(texts.flatMap(text=>Array.from(text)))], codes=new Map<string,number>()
  if(chars.length>65534)throw new Error('図面で使用している文字種が多すぎます')
  let glyphMap='0000'
  const mappings:string[]=[], advances:number[]=[]
  for(const [i,char] of chars.entries()){
    const id=glyph(char.codePointAt(0)!)
    if(!id||id>=glyphCount)throw new Error(`選択したフォントに「${char}」がありません`)
    const cid=i+1
    codes.set(char,cid);glyphMap+=hex4(id);mappings.push(`<${hex4(cid)}> <${utf16(char)}>`)
    advances.push(metric(u16(widths+4*Math.min(id,metricCount-1))))
  }
  let unicode='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'+
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /EasyLiteUnicode def\n/CMapType 2 def\n'+
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'
  for(let i=0;i<mappings.length;i+=100){
    const chunk=mappings.slice(i,i+100)
    unicode+=`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar\n`
  }
  unicode+='endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
  let fontData=''
  const bytes=new Uint8Array(buffer)
  for(let i=0;i<bytes.length;i+=4096)fontData+=bytesHex(bytes.subarray(i,i+4096))+'\n'
  const box=[36,38,40,42].map(delta=>metric(i16(head+delta))).join(' ')
  return {
    encode:(text:string)=>Array.from(text,char=>hex4(codes.get(char)!)).join(''),
    objects:[
      '<< /Type /Font /Subtype /Type0 /BaseFont /EasyLiteEmbedded /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 10 0 R >>',
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /EasyLiteEmbedded /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap 9 0 R /W [1 [${advances.join(' ')}]] >>`,
      `<< /Type /FontDescriptor /FontName /EasyLiteEmbedded /Flags 4 /FontBBox [${box}] /Ascent ${metric(i16(hhea+4))} /Descent ${metric(i16(hhea+6))} /CapHeight ${metric(i16(hhea+4))} /StemV 80 /FontFile2 8 0 R >>`,
      stream(fontData+'>',`/Filter /ASCIIHexDecode /Length1 ${bytes.length}`),
      stream(glyphMap+'>','/Filter /ASCIIHexDecode'),
      stream(unicode),
    ],
  }
}

