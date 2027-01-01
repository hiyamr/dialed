import type { PredictInput, SetupInput, Shot, Suggestion } from './schemas'

const trim = (n: number, dp: number) => String(+n.toFixed(dp))
// 18 g in and 36 g out is "1:2".
export const formatRatio = (doseG: number, yieldG: number) => `1:${trim(yieldG / doseG, 1)}`
export const flowGps = (yieldG: number, seconds: number) => yieldG / seconds
// Undefined without a measured TDS.
export const extractionYieldPct = (doseG: number, yieldG: number, tdsPct?: number) => (tdsPct === undefined ? undefined : (tdsPct * yieldG) / doseG)

export const median = (xs: number[]) => {
  const s = xs.toSorted((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2
}

// Sage timers move in steps of 0.2.
export const timerSeconds = (s: number) => +(Math.round(s * 5) / 5).toFixed(1)
// At one grind setting, grams follow seconds closely.
export function topUp(ranS: number, gotG: number, wantG: number): { leftG: number; moreS: number; totalS: number } {
  const moreS = timerSeconds(((wantG - gotG) * ranS) / gotG)
  return { leftG: +(wantG - gotG).toFixed(1), moreS, totalS: +(ranS + moreS).toFixed(1) }
}

type Row = { label: string; a: string; b: string; changed: boolean }
const show = (v: number | string | undefined, unit = '') => (v === undefined || v === '' ? '—' : `${v}${unit}`)

export function compareShots(a: Shot, b: Shot): { rows: Row[]; preferred?: 'a' | 'b'; liked: boolean } {
  const fields: [string, (s: Shot) => string][] = [
    ['Bean', (s) => `${s.bean.name}, ${s.bean.roaster}`],
    ['Grinder', (s) => s.setup.grinder],
    ['Grind', (s) => s.grind],
    ['Grind time', (s) => show(s.grindS, ' s')],
    ['Coffee in', (s) => show(s.doseG, ' g')],
    ['Coffee out', (s) => show(s.yieldG, ' g')],
    ['Time', (s) => show(s.seconds, ' s')],
    ['Ratio', (s) => formatRatio(s.doseG, s.yieldG)],
    ['Flow', (s) => `${flowGps(s.yieldG, s.seconds).toFixed(2)} g/s`],
    ['Temperature', (s) => show(s.tempC, ' °C')],
    ['Pre-infusion', (s) => show(s.preinfusionS, ' s')],
    ['TDS', (s) => show(s.tdsPct, ' %')],
    ['Extraction', (s) => show(extractionYieldPct(s.doseG, s.yieldG, s.tdsPct)?.toFixed(1), ' %')],
    ['Taste', (s) => show(s.taste)],
    ['Liking', (s) => show(s.rating, ' / 5')],
    ['Drink', (s) => show(s.drinkStyle)],
  ]
  const rows = fields.map(([label, f]) => ({ label, a: f(a), b: f(b), changed: f(a) !== f(b) }))
  const liked = a.rating !== undefined && b.rating !== undefined && a.rating !== b.rating
  const [x, y] = liked ? [-(a.rating as number), -(b.rating as number)] : [Math.abs(measure(a).off), Math.abs(measure(b).off)]
  const bothGood = nextMove(a) === 'repeat' && nextMove(b) === 'repeat'
  const preferred = x === y || (bothGood && !liked) ? undefined : x < y ? 'a' : 'b'
  return { rows, preferred, liked }
}

export const targetYield = (s: Pick<Shot, 'plan' | 'yieldG'>) => s.plan?.yieldG ?? s.yieldG

export const DOSE_TOLERANCE_G = 0.5
export const YIELD_TOLERANCE_G = 3
export const MIN_COMPARABLE = 3

export const isComparable = (s: Shot, q: PredictInput) =>
  s.beanId === q.beanId &&
  s.setupId === q.setupId &&
  s.grind === q.grind &&
  Math.abs(s.doseG - q.doseG) <= DOSE_TOLERANCE_G &&
  Math.abs(targetYield(s) - q.yieldG) <= YIELD_TOLERANCE_G

export function baselinePredict(shots: Shot[], q: PredictInput): { seconds?: number; n: number } {
  const secs = shots.filter((s) => isComparable(s, q)).map((s) => s.seconds)
  return secs.length < MIN_COMPARABLE ? { n: secs.length } : { seconds: median(secs), n: secs.length }
}

export type DurationModel = {
  version: 1
  runId: string
  trainedAt: string
  intercept: number
  numeric: { dose: Scale; yield: Scale; grindBySetup: Record<string, Scale> }
  coef: { dose: number; yield: number; grind: number; bean: Record<string, number>; setup: Record<string, number>; label: Record<string, number> }
  metrics: { n_train: number; n_holdout: number; baseline_mae: number; candidate_mae: number }
  selfcheck?: { input: PredictInput & { finer?: 'lower' | 'higher' }; seconds: number }[]
}
type Scale = { mean: number; scale: number }
const z = (v: number, s: Scale) => (v - s.mean) / (s.scale || 1)

// Keep in step with features() in ml/dialed_train/train.py.
export function modelPredict(m: DurationModel, q: PredictInput, finer?: 'lower' | 'higher'): number | undefined {
  if (!(q.setupId in m.coef.setup)) return undefined // never trained on this grinder
  const g = Number(q.grind)
  const scale = m.numeric.grindBySetup[q.setupId]
  const numericGrind = finer && Number.isFinite(g) && scale
  const labelKey = `${q.setupId}|${q.grind}`
  if (!numericGrind && !(labelKey in m.coef.label)) return undefined
  return (
    m.intercept +
    m.coef.dose * z(q.doseG, m.numeric.dose) +
    m.coef.yield * z(q.yieldG, m.numeric.yield) +
    // larger is always finer
    (numericGrind ? m.coef.grind * z(finer === 'higher' ? g : -g, scale) : (m.coef.label[labelKey] ?? 0)) +
    (m.coef.bean[q.beanId] ?? 0) +
    (m.coef.setup[q.setupId] ?? 0)
  )
}

export const finerText = (s: SetupInput) => (s.grindKind === 'number' ? `a ${s.finer} number` : (s.finerHint ?? 'finer'))
export const coarserText = (s: SetupInput) => (s.grindKind === 'number' ? `a ${s.finer === 'lower' ? 'higher' : 'lower'} number` : `the opposite of “${s.finerHint}”`)

const saidTaste = (q: string) => (/\b((sour|sharp|acid|weak)\w*|tart|thin)\b/i.test(q) ? 'sour' : /\b((bitter|harsh)\w*|burnt|ashy|dry)\b/i.test(q) ? 'bitter' : undefined)
// Fast shots need the same fix as sour ones, slow the same as bitter.
export const tasteFromText = (q: string) => saidTaste(q) ?? (/\b(fast|quick(ly)?)\b/i.test(q) ? 'sour' : /\b(slow(ly)?|choked?)\b/i.test(q) ? 'bitter' : undefined)

type Measured = Pick<Shot, 'doseG' | 'yieldG' | 'seconds' | 'tdsPct' | 'plan'>

// A TDS reading wins. Otherwise use the time the shot would have taken at its target weight.
export function measure(s: Measured): { verdict: 'under' | 'on' | 'over'; run: number; ey?: number; far: boolean; off: number } {
  const ey = extractionYieldPct(s.doseG, s.yieldG, s.tdsPct)
  const run = (s.seconds * targetYield(s)) / s.yieldG
  const [value, low, high] = ey === undefined ? [run, 25, 32] : [ey, 18, 22]
  return { verdict: value < low ? 'under' : value > high ? 'over' : 'on', run, ey, far: ey === undefined && (run < 20 || run > 40), off: (value - (low + high) / 2) / (high - low) }
}

export const nextMove = (shot: Measured & Pick<Shot, 'taste'>, asked?: Shot['taste']): 'finer' | 'coarser' | 'repeat' => {
  const { verdict } = measure(shot)
  const says = asked ?? (shot.taste === 'balanced' || verdict === 'on' ? shot.taste : verdict)
  return says === 'sour' || says === 'under' ? 'finer' : says === 'bitter' || says === 'over' ? 'coarser' : 'repeat'
}

export function judge(shot: Measured & Pick<Shot, 'taste'>): { mark: NonNullable<Shot['taste']>; word: string } {
  const { verdict, ey } = measure(shot)
  const mark = ({ finer: 'sour', repeat: 'balanced', coarser: 'bitter' } as const)[nextMove(shot)]
  if (mark === 'balanced') return { mark, word: 'Good' }
  if (verdict === 'on') return { mark, word: mark === 'sour' ? 'Sour' : 'Bitter' }
  const [under, over] = ey === undefined ? ['Too fast', 'Too slow'] : ['Under-extracted', 'Over-extracted']
  return { mark, word: mark === 'sour' ? under : over }
}

export function landed(s: Measured): string {
  const { run, ey } = measure(s)
  if (ey !== undefined) return `${ey.toFixed(1)}% extracted`
  const missed = Math.abs(targetYield(s) - s.yieldG) > YIELD_TOLERANCE_G
  return `${s.yieldG} g in ${s.seconds} s${missed ? `, or about ${Math.round(run)} s at ${targetYield(s)} g` : ''}`
}

export function readShot(s: Measured): string {
  const { verdict, ey } = measure(s)
  if (ey !== undefined) return `${landed(s)}. ${verdict === 'on' ? 'That is in' : verdict === 'under' ? 'That is under' : 'That is over'} the usual 18 to 22%.`
  return `${landed(s)}. ${verdict === 'on' ? 'That is on target.' : `That is ${verdict === 'under' ? 'fast' : 'slow'}. Aim for 25 to 30 s.`}`
}

// Negative steps go coarser. Undefined on a lettered dial or past zero.
export function finerBy(setup: SetupInput, grind: string, steps: number): string | undefined {
  const g = Number(grind)
  if (setup.grindKind !== 'number' || grind.trim() === '' || !Number.isFinite(g)) return undefined
  const next = +(g + (setup.finer === 'lower' ? -steps : steps)).toFixed(2)
  return next < 0 ? undefined : String(next)
}

// Fast but bitter, or slow but sour. No grind change fixes both.
export const uneven = (shot: Measured, question: string) => {
  const taste = saidTaste(question)
  const { verdict } = measure(shot)
  return (verdict === 'under' && taste === 'bitter') || (verdict === 'over' && taste === 'sour')
}

export function ruleSuggestion(shot: Shot | undefined, question = ''): Suggestion {
  const base = { source: 'rules' as const, shotIds: shot ? [shot.id] : [] }
  if (!shot)
    return {
      ...base,
      adjustment: 'Start with 18 g in and about 36 g out, in 25 to 30 seconds.',
      keepFixed: 'Coffee in and coffee out, so only the grind moves.',
      why: 'You have no shots with this bag yet. This is a common starting recipe, not something learned from your coffee.',
    }
  const keepFixed = `${shot.doseG} g in and ${shot.yieldG} g out.`
  const ran = readShot(shot)
  const asked = tasteFromText(question)
  if (uneven(shot, question))
    return {
      ...base,
      adjustment: 'Spread the coffee evenly and tamp it level, then make the same shot again.',
      keepFixed: `Grind ${shot.grind}, ${keepFixed}`,
      why: `${ran} ${asked === 'bitter' ? 'Bitter' : 'Sour'} is unusual at that speed. It often means the water found an easy way through part of the coffee, so some gave too much and some too little.`,
    }
  const tasted = !!asked || measure(shot).verdict === 'on'
  switch (nextMove(shot, asked)) {
    case 'finer':
      return {
        ...base,
        adjustment: `Grind a little finer (${finerText(shot.setup)} on the ${shot.setup.grinder}).`,
        keepFixed,
        why: `${ran} ${tasted ? 'Sour or fast usually means the water ran through too quickly. ' : ''}A finer grind slows the water down and extracts more.`,
      }
    case 'coarser':
      return {
        ...base,
        adjustment: `Grind a little coarser (${coarserText(shot.setup)} on the ${shot.setup.grinder}).`,
        keepFixed,
        why: `${ran} ${tasted ? 'Bitter or slow usually means the water spent too long in the coffee. ' : ''}A coarser grind speeds the water up and extracts less.`,
      }
    default:
      return {
        ...base,
        adjustment: 'Leave it alone and pull the same shot again.',
        keepFixed: `Grind ${shot.grind}, ${keepFixed}`,
        why: `${ran} ${shot.taste === 'balanced' ? 'You called it balanced, so see if it happens twice.' : 'See if it happens twice before you change anything.'}`,
      }
  }
}
