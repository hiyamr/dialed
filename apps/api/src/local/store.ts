// Development only. Keeps data in .local/ instead of AWS.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { type Blobs, MemoryTable } from '../table'

export const LOCAL_DIR = process.env.DIALED_LOCAL_DIR ?? join(import.meta.dirname, '../../../../.local')
export const openLocalTable = () => new MemoryTable(join(LOCAL_DIR, 'db.json'))

export class FileBlobs implements Blobs {
  constructor(readonly root = join(LOCAL_DIR, 'blobs')) {}
  path = (key: string) => join(this.root, key)
  async get(key: string) {
    try {
      return readFileSync(this.path(key), 'utf8')
    } catch {
      return undefined
    }
  }
  async put(key: string, body: string) {
    mkdirSync(dirname(this.path(key)), { recursive: true })
    writeFileSync(this.path(key), body)
  }
  async delete(key: string) {
    rmSync(this.path(key), { force: true })
  }
  async list(prefix: string) {
    try {
      return readdirSync(this.root, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => relative(this.root, join(e.parentPath, e.name)).replaceAll('\\', '/'))
        .filter((k) => k.startsWith(prefix))
    } catch {
      return []
    }
  }
}
