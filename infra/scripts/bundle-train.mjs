// SageMaker wants a tar.gz with train.py at the top level.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'dist'), { recursive: true })
// Relative paths, because GNU tar reads "C:\..." as a remote host.
execFileSync('tar', ['-czf', 'dist/sourcedir.tar.gz', '-C', '../ml/dialed_train', 'train.py'], { cwd: root, stdio: 'inherit' })
