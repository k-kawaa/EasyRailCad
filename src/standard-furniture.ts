import { rectangle } from './geometry.ts'
import type { Part } from './model.ts'

const tableSizes = [[1200,450],[1800,450],[1800,600]] as const

function footprint(id:string,name:string,width:number,depth:number,outline:string,revision=1):Part {
  return {
    id,revision,
    name:`${name} ${width} × ${depth} mm`,
    category:'レイアウトボード・机',
    manufacturer:'',
    model:'',
    description:`${outline}。配置基準点は左下の角です。`,
    geometry:rectangle({x:0,y:0},{x:width,y:depth}),
  }
}

export const standardBoards=[
  footprint('layout-board-600x900','レイアウトボード',600,900,'ボードの平面外形'),
  footprint('combination-board-a-600x300','コンビネーションボードA',600,300,'ボードの平面外形'),
]

export const standardFurniture=tableSizes.map(([width,depth])=>
  footprint(`generic-table-${width}x${depth}`,'長机',width,depth,'汎用長机の天板外形',2))
