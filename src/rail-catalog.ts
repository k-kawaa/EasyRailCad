import { parsePart } from './validation.ts'
import testData from '../data/rails/test.json' with { type: 'json' }
import tomixData from '../data/rails/tomix.json' with { type: 'json' }

export const standardRails=[...tomixData,...testData].map(value=>parsePart(value))
