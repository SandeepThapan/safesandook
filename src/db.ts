// Everything lives in IndexedDB on this device. Only encrypted data is written here.
import type { Box, VaultHeader } from './crypto'
export type Rec = Box & { id: string }
type Store = 'vault' | 'items' | 'blobs'

let conn: Promise<IDBDatabase> | null = null
const db = () => conn ??= new Promise((ok, no) => {
  const r = indexedDB.open('safesandook', 1)
  r.onupgradeneeded = () => {
    r.result.createObjectStore('vault')
    r.result.createObjectStore('items', { keyPath: 'id' })
    r.result.createObjectStore('blobs', { keyPath: 'id' })
  }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => { conn = null; no(r.error) }
})

/** One all-or-nothing write: a crash or full phone never leaves half a file. */
export async function write(fn: (s: (n: Store) => IDBObjectStore) => void) {
  const t = (await db()).transaction(['vault', 'items', 'blobs'], 'readwrite')
  return new Promise<void>((ok, no) => {
    t.oncomplete = () => ok()
    t.onabort = t.onerror = () => no(t.error)
    try { fn(n => t.objectStore(n)) } catch (e) { t.abort(); no(e) }
  })
}
async function read<T>(store: Store, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const r = fn((await db()).transaction(store).objectStore(store))
  return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
}
export const getHeader = () => read<VaultHeader | undefined>('vault', s => s.get('main'))
export const allItems = () => read<Rec[]>('items', s => s.getAll())
export const blobIds = () => read<string[]>('blobs', s => s.getAllKeys())
export const getBlob = (id: string) => read<Rec | undefined>('blobs', s => s.get(id))
