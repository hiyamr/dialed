// Setups store plain names. One that matches this list gets a photo.
import type { BeanInput, Setup, SetupInput } from '@dialed/core'
import { finerBy, measure, nextMove, type Shot, timerSeconds } from '@dialed/core'

export type Dial = Pick<SetupInput, 'grindKind' | 'finer' | 'finerHint'>
export type Gear = {
  name: string
  dial?: Dial
  step?: number
  dosing?: SetupInput['dosing']
  // Sources are in gear-sources.md.
  start?: number
  roastStep?: number
  builtIn?: string
  photo?: string
}
const LOWER: Dial = { grindKind: 'number', finer: 'lower' }

export const MACHINES: Gear[] = [
  { name: 'Sage Bambino Plus' },
  { name: 'Sage Bambino' },
  { name: 'Sage Barista Express', builtIn: 'Sage Barista Express grinder' },
  { name: 'Sage Barista Pro', builtIn: 'Sage Barista Pro grinder' },
  { name: 'Sage Dual Boiler' },
  { name: 'Gaggia Classic' },
  { name: 'De’Longhi Dedica' },
  { name: 'Rancilio Silvia' },
  { name: 'Rancilio Silvia Pro X' },
  { name: 'Lelit Anna' },
  { name: 'Lelit Mara X' },
  { name: 'Lelit Bianca' },
  { name: 'Profitec Go' },
  { name: 'Rocket Appartamento' },
  { name: 'La Marzocco Linea Mini' },
  { name: 'ECM Synchronika' },
  { name: 'Ascaso Steel Duo' },
  { name: 'Flair 58' },
  { name: 'La Pavoni Europiccola' },
]

export const GRINDERS: Gear[] = [
  { name: 'Sage Smart Grinder Pro', dial: LOWER, dosing: 'time', start: 12, roastStep: 2 },
  { name: 'Sage Dose Control Pro', dial: LOWER, dosing: 'time', start: 15, roastStep: 2 },
  { name: 'Niche Zero', dial: LOWER, dosing: 'weigh', start: 15, roastStep: 2 },
  { name: 'Eureka Mignon Specialita', dial: LOWER, step: 0.25, dosing: 'time' },
  { name: 'Eureka Mignon Silenzio', dial: LOWER, step: 0.25, dosing: 'time' },
  { name: 'Baratza Encore ESP', dial: LOWER, dosing: 'weigh', start: 10, roastStep: 2 },
  { name: 'Baratza Sette 270', dial: { grindKind: 'label', finerHint: 'a lower number, then towards A' }, dosing: 'time' },
  { name: 'DF64', dial: LOWER, dosing: 'weigh', start: 16, roastStep: 8 },
  { name: 'DF54', dial: LOWER, dosing: 'weigh' },
  { name: 'Fellow Opus', dial: LOWER, step: 0.25, dosing: 'weigh', start: 1.75, roastStep: 0.25 },
  { name: 'Mahlkönig X54', dial: LOWER, step: 0.5, dosing: 'time' },
  { name: 'Mazzer Philos', dosing: 'weigh' },
  { name: 'Varia VS3', dosing: 'weigh' },
  { name: 'Timemore Sculptor 064S', dosing: 'weigh' },
  { name: 'Comandante C40', dial: LOWER, dosing: 'weigh', start: 10, roastStep: 2 },
  { name: 'Kinu M47', dial: LOWER, step: 0.1, dosing: 'weigh' },
  { name: 'Sage Barista Express grinder', dial: LOWER, photo: 'Sage Barista Express', dosing: 'time', start: 8, roastStep: 1 },
  { name: 'Sage Barista Pro grinder', dial: LOWER, photo: 'Sage Barista Pro', dosing: 'time', start: 15, roastStep: 2 },
]

// Breville and Sage sell the same machines.
export const key = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f’']/g, '')
    .replace(/^breville /, 'sage ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const byKey = new Map([...MACHINES, ...GRINDERS].map((g) => [key(g.name), g]))

export const findGear = (name: string) => byKey.get(key(name))
export const photoOf = (name: string) => {
  const g = findGear(name)
  return g && `/gear/${key(g.photo ?? g.name)}.webp`
}
export const stepOf = (grinder: string, grind = '') => {
  const g = findGear(grinder)
  return g ? (g.step ?? 1) : grind.includes('.') ? 0.5 : 1
}
export const nextGrind = (last: Shot) => {
  const move = nextMove(last)
  const step = stepOf(last.setup.grinder, last.grind)
  const turning = move !== 'repeat'
  const turn = (n: number) => finerBy(last.setup, last.grind, move === 'finer' ? n : -n)
  // Way off target gets a double step, if the dial has room.
  return { move, step, turning, next: turning ? ((measure(last).far ? turn(2 * step) : undefined) ?? turn(step)) : last.grind }
}

export const dosingOf = (s: Pick<SetupInput, 'grinder' | 'dosing'>) => s.dosing ?? findGear(s.grinder)?.dosing
// Only a first guess. The form corrects it once you weigh the dose.
const FIRST_S = 10

const ROASTS = ['light', 'medium', 'dark']
export function startFor(bean: BeanInput, setup: Setup, shots: Shot[], now = Date.now()) {
  const g = findGear(setup.grinder)
  const own = shots.filter((s) => s.setupId === setup.id)
  const from = own.find((s) => nextMove(s) === 'repeat') ?? own[0]
  const level = (b: BeanInput) => ROASTS.indexOf(b.roastLevel ?? 'medium')
  const usual = g?.start && setup.grindKind === 'number' && setup.finer === g.dial?.finer ? String(g.start) : undefined
  const base = from ? (nextGrind(from).next ?? from.grind) : usual
  // Dark beans want a coarser grind, light ones finer.
  const darker = level(bean) - (from ? level(from.bean) : 1)
  const grind = base && (finerBy(setup, base, -darker * (g?.roastStep ?? stepOf(setup.grinder, base))) ?? base)
  const doseG = own[0]?.doseG ?? 18
  const timed = own.find((s) => s.grindS)
  const seconds = timed?.grindS ? (timed.grindS * doseG) / timed.doseG : (FIRST_S * doseG) / 18

  const days = Math.floor((now - new Date(bean.roastDate).getTime()) / 86_400_000)
  const why = [
    from ? `Your ${from.bean.name} points to ${base} on this grinder.` : usual ? `${usual} is the usual starting point on a ${setup.grinder}.` : undefined,
    base && grind !== base ? `This is a ${darker > 0 ? 'darker' : 'lighter'} roast, so it begins ${darker > 0 ? 'coarser' : 'finer'}.` : undefined,
    bean.roastLevel ? undefined : 'This bag has no roast level, so this assumes medium.',
    days > 28 ? `It was roasted ${days} days ago. Older coffee tends to run fast, so you may need to go finer.` : undefined,
    days >= 0 && days < 5 ? 'It is very fresh. Coffee settles down about five days after roasting.' : undefined,
  ].filter(Boolean)
  return {
    grind,
    doseG,
    yieldG: Math.round(doseG * (bean.roastLevel === 'light' ? 2.2 : 2)),
    grindS: dosingOf(setup) === 'time' ? timerSeconds(seconds) : undefined,
    why: why.join(' '),
  }
}
export const search = <T>(list: T[], query: string, text: (item: T) => string) => {
  const words = key(
    query
      .trim()
      .toLowerCase()
      .replace(/\bbreville\b/g, 'sage'),
  )
    .split('-')
    .filter(Boolean)
  return list.filter((x) => {
    const t = key(text(x))
    return words.every((w) => t.includes(w))
  })
}
