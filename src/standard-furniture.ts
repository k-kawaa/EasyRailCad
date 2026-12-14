import { rectangle } from './geometry.ts'
import type { Part } from './model.ts'

const tableSizes = [[1200,450],[1800,450],[1800,600]] as const

export const standardFurniture: Part[] = tableSizes.map(([width,depth])=>({
  id:`generic-table-${width}x${depth}`,
  revision:1,
  name:`長机 ${width} × ${depth} mm`,
  category:'家具',
  manufacturer:'',
  model:'',
  description:'汎用長机の天板外形。配置基準点は左下の角です。',
  geometry:rectangle({x:0,y:0},{x:width,y:depth}),
}))
