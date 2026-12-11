let opening: Promise<IDBDatabase> | undefined
function database() {
  opening ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('easy-lite-cad',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('documents')
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>{ db.close(); opening=undefined }
      resolve(db)
    }
    request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(new Error('別のタブが保存領域を使用中です'))
  }).catch(error=>{ opening=undefined; throw error })
  return opening
}
export async function read(key: string): Promise<unknown> {
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('documents','readonly'), request=tx.objectStore('documents').get(key)
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error)
  })
}
export async function write(key: string, value: unknown) {
  const db=await database()
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('documents','readwrite'), store=tx.objectStore('documents')
    if (value===undefined) store.delete(key)
    else store.put(value,key)
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}
export function selectJson(): Promise<unknown> {
  return new Promise((resolve,reject)=>{
    const input=document.createElement('input')
    input.type='file'; input.accept='.json,application/json'
    input.oncancel=()=>resolve(undefined)
    input.onchange=async()=>{
      const file=input.files?.[0]
      if (!file) { resolve(undefined); return }
      try {
        if (file.size>50*1024*1024) throw new Error('JSONファイルが50 MiBを超えています')
        resolve(JSON.parse(await file.text()))
      } catch(error) { reject(error) }
    }
    input.click()
  })
}
export function download(name: string, data: BlobPart, type: string) {
  const objectUrl=URL.createObjectURL(new Blob([data],{type}))
  const link=document.createElement('a')
  link.href=objectUrl; link.download=name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(objectUrl),30000)
}
export const jsonDownload=(name:string,value:unknown)=>
  download(name,JSON.stringify(value,null,2),'application/json')

