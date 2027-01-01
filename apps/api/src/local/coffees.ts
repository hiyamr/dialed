// Packs the private coffee list and photos into the one file the API serves.
// On AWS, copy it to shared/coffees.json in the data bucket.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FileBlobs } from './store'

const src = join(import.meta.dirname, '../../../../coffees.private')
const list = (JSON.parse(readFileSync(join(src, 'coffees.json'), 'utf8')) as { photo?: boolean }[]).map(({ photo, ...coffee }) => coffee)
const photos = Object.fromEntries(
  readdirSync(join(src, 'photos'))
    .filter((f) => f.endsWith('.webp'))
    .map((f) => [f.slice(0, -'.webp'.length), `data:image/webp;base64,${readFileSync(join(src, 'photos', f)).toString('base64')}`]),
)
const blobs = new FileBlobs()
await blobs.put('shared/coffees.json', JSON.stringify({ list, photos }))
console.log(`${list.length} coffees, ${Object.keys(photos).length} photos -> ${blobs.path('shared/coffees.json')}`)
