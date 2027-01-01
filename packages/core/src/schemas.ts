import { z } from 'zod'

// Ids are made on the phone, so check them.
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const text = (max: number) => z.string().trim().min(1).max(max)
const optionalText = (max: number) => z.string().trim().max(max).optional()

export const beanInput = z.object({
  name: text(80),
  roaster: text(80),
  roastDate: z.iso.date(),
  origin: optionalText(80),
  roastLevel: z.enum(['light', 'medium', 'dark']).optional(),
  process: optionalText(80),
  tastingNotes: optionalText(200),
})

export const setupFields = z.object({
  machine: text(80),
  grinder: text(80),
  // Each setup says which way is finer, because grinders disagree.
  grindKind: z.enum(['number', 'label']),
  finer: z.enum(['lower', 'higher']).optional(),
  finerHint: optionalText(80),
  dosing: z.enum(['weigh', 'time', 'auto']).optional(),
})
export const setupInput = setupFields.superRefine((s, ctx) => {
  if (s.grindKind === 'number' && !s.finer) ctx.addIssue({ code: 'custom', path: ['finer'], message: 'Say which direction grinds finer' })
  if (s.grindKind === 'label' && !s.finerHint) ctx.addIssue({ code: 'custom', path: ['finerHint'], message: 'Describe how to go finer on this grinder' })
})

const grams = (max: number) => z.number().positive().max(max)
export const recipeFields = z.object({
  grind: text(20),
  doseG: grams(40),
  yieldG: grams(200),
  seconds: z.number().positive().max(180).optional(),
  tempC: z.number().min(70).max(110).optional(),
})
export const recipeInput = recipeFields.extend({
  name: text(80),
  beanId: idSchema.optional(),
  setupId: idSchema.optional(),
})

export const TASTES = ['sour', 'balanced', 'bitter'] as const
export const shotInput = z.object({
  brewedAt: z.iso.datetime(),
  beanId: idSchema,
  setupId: idSchema,
  repeatOf: idSchema.optional(),
  // The plan, kept apart from what was measured.
  plan: recipeFields.optional(),
  grind: text(20),
  doseG: grams(40),
  yieldG: grams(200),
  seconds: z.number().positive().max(180),
  grindS: z.number().positive().max(120).optional(),
  tempC: z.number().min(70).max(110).optional(),
  preinfusionS: z.number().min(0).max(60).optional(),
  tdsPct: z.number().positive().max(25).optional(),
  notes: optionalText(1000),
  rating: z.number().int().min(1).max(5).optional(),
  taste: z.enum(TASTES).optional(),
  drinkStyle: optionalText(40),
  drinkNotes: optionalText(500),
})

export const KINDS = ['beans', 'setups', 'recipes', 'shots'] as const
export type Kind = (typeof KINDS)[number]
export const inputSchemas = { beans: beanInput, setups: setupInput, recipes: recipeInput, shots: shotInput }

// opId lets the server spot a retry.
export const writeEnvelope = <T extends z.ZodType>(data: T) => z.object({ data, opId: idSchema, baseVersion: z.number().int().positive().optional() })

type Meta = { id: string; version: number; createdAt: string; updatedAt: string }
export type BeanInput = z.infer<typeof beanInput>
export type SetupInput = z.infer<typeof setupInput>
export type RecipeInput = z.infer<typeof recipeInput>
export type ShotInput = z.infer<typeof shotInput>
export type Bean = BeanInput & Meta
export type Setup = SetupInput & Meta
export type Recipe = RecipeInput & Meta
// A copy of the bean and setup as they were, so later edits don't change old shots.
export type Shot = ShotInput & Meta & { bean: BeanInput; setup: SetupInput }

export const snapshot = (bean: BeanInput, setup: SetupInput) => ({
  bean: beanInput.parse(bean),
  setup: setupFields.parse(setup),
})

export const predictInput = z.object({
  beanId: idSchema,
  setupId: idSchema,
  grind: text(20),
  doseG: grams(40),
  yieldG: grams(200),
})
export type PredictInput = z.infer<typeof predictInput>

export const assistantInput = z.object({
  question: text(500),
  beanId: idSchema.optional(),
  // Capped so a long chat costs the same as a short one.
  history: z
    .array(z.object({ from: z.enum(['you', 'ai']), text: text(700) }))
    .max(8)
    .default([]),
})

export const suggestionSchema = z.object({
  adjustment: text(300),
  keepFixed: text(300),
  why: text(600),
  shotIds: z.array(idSchema).max(12),
})
export type Suggestion = z.infer<typeof suggestionSchema> & { source: 'rules' | 'ai' }
export const replySchema = z.object({ reply: text(600), shotIds: z.array(idSchema).max(12).default([]) })

export type BeanAggregate = {
  beanId: string
  n: number
  medianSeconds: number
  ratedN: number
  avgRating?: number
  bestShotId?: string
  lastBrewedAt: string
}
