// pnpm train:local --user demo
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { acceptModel, exportDataset } from '../jobs'
import { FileBlobs, openLocalTable } from './store'

const flag = process.argv.indexOf('--user')
const name = flag > 0 ? process.argv[flag + 1] : undefined
if (!name) throw new Error('Usage: pnpm train:local --user <development sign-in name>')
const user = `dev-${name}`

const blobs = new FileBlobs()
const { count } = await exportDataset(openLocalTable(), blobs, user)
console.log(`Dataset: ${count} of ${name}'s real logged shots`)

const ml = join(import.meta.dirname, '../../../../ml')
const python = process.env.PYTHON ?? [join(ml, '.venv/Scripts/python.exe'), join(ml, '.venv/bin/python')].find(existsSync) ?? 'python'
const runId = `local-${new Date().toISOString().replace(/[-:.]/g, '')}`
const trained = spawnSync(
  python,
  ['-m', 'dialed_train', '--data', blobs.path(`datasets/shots/user=${user}/shots.jsonl`), '--out', blobs.path(`models/${user}/runs/${runId}`), '--run-id', runId],
  { cwd: ml, stdio: 'inherit' },
)
if (trained.status !== 0) throw new Error('Training failed. Is the Python environment set up? See infra/README.md, "Train locally".')

const result = await acceptModel(blobs, { user, runId })
console.log(result.accepted ? `Accepted: ${result.reason}. Predictions now use this model.` : `Baseline stays active: ${result.reason}.`)
