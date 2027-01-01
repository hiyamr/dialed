import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { type DurationModel, modelPredict } from '../src'

// Python made these predictions. Scoring the same model here must match.
const model: DurationModel = JSON.parse(readFileSync(new URL('../../../ml/tests/fixtures/synthetic_model.json', import.meta.url), 'utf8'))

test('TypeScript scoring matches the Python trainer', () => {
  expect(model.selfcheck?.length).toBe(3)
  for (const { input, seconds } of model.selfcheck ?? []) expect(modelPredict(model, input, input.finer)).toBeCloseTo(seconds, 4)
})

test('no personal estimate for a grinder or grind label the model never saw', () => {
  const q = model.selfcheck?.[0]?.input
  if (!q) throw new Error('fixture has no selfcheck rows')
  expect(modelPredict(model, { ...q, setupId: 'another-grinder' }, 'lower')).toBeUndefined()
  expect(modelPredict(model, { ...q, grind: '2B' }, undefined)).toBeUndefined()
})
