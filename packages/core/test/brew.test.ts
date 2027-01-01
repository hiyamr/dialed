import { expect, test } from 'vitest'
import {
  baselinePredict,
  compareShots,
  extractionYieldPct,
  finerBy,
  flowGps,
  formatRatio,
  judge,
  measure,
  nextMove,
  readShot,
  ruleSuggestion,
  type Shot,
  setupInput,
  shotInput,
  tasteFromText,
  topUp,
} from '../src'

const setup = { machine: 'Gaggia Classic', grinder: 'Niche Zero', grindKind: 'number', finer: 'lower' } as const
const shot = (over: Partial<Shot> = {}): Shot => ({
  id: 'shot-0001',
  version: 1,
  createdAt: '',
  updatedAt: '',
  brewedAt: '2026-12-01T08:00:00.000Z',
  beanId: 'bean-0001',
  setupId: 'setup-0001',
  grind: '12',
  doseG: 18,
  yieldG: 36,
  seconds: 28,
  bean: { name: 'Red Brick', roaster: 'Square Mile', roastDate: '2026-11-20' },
  setup,
  ...over,
})

test('the worked example: 18 g in, 36 g out, 28 s', () => {
  expect(formatRatio(18, 36)).toBe('1:2')
  expect(flowGps(36, 28).toFixed(2)).toBe('1.29')
  expect(extractionYieldPct(18, 36, 9)).toBe(18)
  expect(extractionYieldPct(18, 36, undefined)).toBeUndefined()
  expect(formatRatio(18, 40)).toBe('1:2.2')
})

test('a short dose says how much longer to grind, a heavy one how much to take out', () => {
  expect(topUp(10, 11, 18)).toEqual({ leftG: 7, moreS: 6.4, totalS: 16.4 })
  expect(topUp(10, 21, 18)).toEqual({ leftG: -3, moreS: -1.4, totalS: 8.6 })
  expect(topUp(16.4, 18, 18)).toEqual({ leftG: 0, moreS: 0, totalS: 16.4 })
})

test('schemas reject bad input and require a grind direction', () => {
  expect(setupInput.safeParse({ ...setup, finer: undefined }).success).toBe(false)
  expect(setupInput.safeParse({ machine: 'm', grinder: 'g', grindKind: 'label', finerHint: 'towards Fine' }).success).toBe(true)
  expect(shotInput.safeParse({ brewedAt: 'yesterday', beanId: 'bean-0001', setupId: 'setup-0001', grind: '12', doseG: 18, yieldG: 36, seconds: 28 }).success).toBe(false)
  expect(shotInput.safeParse({ brewedAt: '2026-12-01T08:00:00.000Z', beanId: 'bean-0001', setupId: 'setup-0001', grind: '2B', doseG: 18, yieldG: 36, seconds: -1 }).success).toBe(
    false,
  )
})

test('compare highlights what changed and which was preferred', () => {
  const { rows, preferred } = compareShots(shot({ rating: 3 }), shot({ id: 'shot-0002', grind: '11', seconds: 31, rating: 4 }))
  expect(rows.filter((r) => r.changed).map((r) => r.label)).toEqual(['Grind', 'Time', 'Flow', 'Liking'])
  expect(preferred).toBe('b')
  expect(compareShots(shot(), shot()).preferred).toBeUndefined()
})

test('baseline needs three comparable shots, then returns their median', () => {
  const q = { beanId: 'bean-0001', setupId: 'setup-0001', grind: '12', doseG: 18, yieldG: 36 }
  const history = [shot({ seconds: 26 }), shot({ seconds: 30 }), shot({ grind: '14', seconds: 19 }), shot({ doseG: 20, seconds: 40 })]
  expect(baselinePredict(history, q)).toEqual({ n: 2 })
  expect(baselinePredict([...history, shot({ seconds: 27, yieldG: 44, plan: { grind: '12', doseG: 18, yieldG: 36 } })], q)).toEqual({ seconds: 27, n: 3 })
})

test('rules respect each grinder’s own direction', () => {
  expect(ruleSuggestion(shot(), 'This tasted sour').adjustment).toContain('a lower number')
  expect(ruleSuggestion(shot({ setup: { ...setup, finer: 'higher' } }), 'sour').adjustment).toContain('a higher number')
  expect(ruleSuggestion(shot({ taste: 'bitter', setup: { machine: 'm', grinder: 'g', grindKind: 'label', finerHint: 'towards Fine' } })).adjustment).toContain(
    'opposite of “towards Fine”',
  )
  expect(ruleSuggestion(shot({ taste: 'bitter' }), 'It ran too fast').adjustment).toContain('finer')
  expect(ruleSuggestion(shot({ taste: 'balanced' }), 'Too slow, can it be faster?').adjustment).toContain('coarser')
  expect(ruleSuggestion(shot({ seconds: 18 }), 'It tasted bitter').adjustment).toContain('tamp it level')
  expect(ruleSuggestion(shot({ seconds: 40 }), 'It tasted sour').adjustment).toContain('tamp it level')
  expect(ruleSuggestion(shot({ seconds: 40 }), 'It ran too fast').adjustment).toContain('finer')
  const empty = ruleSuggestion(undefined, 'sour')
  expect(empty.shotIds).toEqual([])
})

test('a taste is only heard when it is said, not inside another word', () => {
  for (const q of ['What do you think?', 'Where do I start?', 'What should I tweak?', 'Anything else?']) expect(tasteFromText(q)).toBeUndefined()
  expect(['It was acidic', 'too much sourness', 'thin and weak'].map(tasteFromText)).toEqual(['sour', 'sour', 'sour'])
  expect(['I think it was bitter', 'a dry finish'].map(tasteFromText)).toEqual(['bitter', 'bitter'])
})

test('the next move needs no taste: measurements decide, and taste settles it once they are on target', () => {
  expect([20, 28, 38].map((seconds) => nextMove(shot({ seconds })))).toEqual(['finer', 'repeat', 'coarser'])
  expect(nextMove(shot({ taste: 'sour' }))).toBe('finer')
  expect(nextMove(shot({ taste: 'bitter' }))).toBe('coarser')
  expect(nextMove(shot({ taste: 'sour', seconds: 40 }))).toBe('coarser')
  expect(nextMove(shot({ taste: 'balanced', seconds: 20 }))).toBe('repeat')
  expect(nextMove(shot({ seconds: 28, tdsPct: 8 }))).toBe('finer') // 16%
  expect(nextMove(shot({ seconds: 20, tdsPct: 10 }))).toBe('repeat') // 20%
  // Running on to 45 g doesn't fix a fast shot.
  const late = shot({ yieldG: 45, seconds: 28, plan: { grind: '12', doseG: 18, yieldG: 36 } })
  expect(nextMove(late)).toBe('finer')
  expect(readShot(late)).toBe('45 g in 28 s, or about 22 s at 36 g. That is fast. Aim for 25 to 30 s.')
  expect([15, 22, 45].map((seconds) => measure(shot({ seconds })).far)).toEqual([true, false, true])
})

test('every shot gets a verdict from its numbers, whether or not anyone tasted it', () => {
  expect([20, 28, 38].map((seconds) => judge(shot({ seconds, taste: undefined, rating: undefined })).word)).toEqual(['Too fast', 'Good', 'Too slow'])
  expect(judge(shot({ taste: 'sour' }))).toEqual({ mark: 'sour', word: 'Sour' })
  expect(judge(shot({ taste: 'sour', seconds: 40 })).word).toBe('Too slow')
  const [slow, good] = [shot({ seconds: 38, rating: undefined }), shot({ rating: undefined })]
  expect(compareShots(slow, good)).toMatchObject({ preferred: 'b', liked: false })
  expect(compareShots(good, { ...good, seconds: 31 }).preferred).toBeUndefined()
  expect(compareShots({ ...slow, rating: 5 }, { ...good, rating: 2 })).toMatchObject({ preferred: 'a', liked: true })
})

test('the dial moves in the grinder’s own direction and stops at its end', () => {
  expect(finerBy(setup, '12', 1)).toBe('11')
  expect(finerBy(setup, '12', -1)).toBe('13')
  expect(finerBy({ ...setup, finer: 'higher' }, '2.25', 0.25)).toBe('2.5')
  expect(finerBy(setup, '0', 1)).toBeUndefined() // nothing below zero
  expect(finerBy({ machine: 'm', grinder: 'g', grindKind: 'label', finerHint: 'towards A' }, '9E', 1)).toBeUndefined()
})
