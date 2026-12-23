import * as C from './crypto'
import * as db from './db'
import type { Box, VaultHeader } from './crypto'
import type { Rec } from './db'

export type Item = {
  id: string; kind: 'file' | 'note'; title: string; folder: string; note: string; expiry: string
  name?: string; mime?: string; size?: number; thumb?: string; created: number; updated: number
}
export type Folder = { id: string; name: string }
export type Settings = { folders: Folder[]; lockMinutes: number; lastBackup: number }

export const MAX_FILE = 100 * 1024 * 1024
const DEFAULTS: Settings = {
  folders: ['ID', 'Bank', 'Medical', 'Education', 'Vehicle', 'Other'].map(n => ({ id: n.toLowerCase(), name: n })),
  lockMinutes: 1, lastBackup: 0,
}
let key: CryptoKey | null = null
const K = () => { if (!key) throw new Error('Sandook is locked'); return key }

export const hasVault = async () => !!(await db.getHeader())
export const lock = () => { key = null }

export async function create(password: string) {
  const v = await C.createVault(password)
  const s = await C.sealJson(v.key, DEFAULTS, 'settings')
  await db.write(o => { o('vault').add(v.header, 'main'); o('items').put({ id: 'settings', ...s }) })
  key = v.key
  // Ask the browser not to clear this data when the phone is low on space.
  await navigator.storage?.persist?.().catch(() => false)
  return v.recovery
}
export async function unlock(secret: string, how: 'password' | 'recovery' = 'password', newPassword?: string) {
  const h = (await db.getHeader())!
  const k = await C.unlockKey(h, secret, how)
  if (newPassword) {
    const next = await C.rewrap(h, secret, how, newPassword)
    await db.write(o => o('vault').put(next, 'main'))
  }
  key = k
}
export async function changePassword(current: string, next: string) {
  const h = await C.rewrap((await db.getHeader())!, current, 'password', next)
  await db.write(o => o('vault').put(h, 'main'))
}

export async function newRecoveryKey(password: string) {
  const r = await C.newRecovery((await db.getHeader())!, password)
  await db.write(o => o('vault').put(r.header, 'main'))
  return r.recovery
}
/** Checks a password without changing anything. Throws when it is wrong. */
export const checkPassword = async (p: string) => { await C.unlockKey((await db.getHeader())!, p, 'password') }

export async function load() {
  const items: Item[] = []
  let settings = DEFAULTS
  for (const r of await db.allItems()) {
    if (r.id === 'settings') settings = { ...DEFAULTS, ...await C.openJson(K(), r, 'settings') }
    else items.push(await C.openJson(K(), r, 'item:' + r.id))
  }
  return { items: items.sort((a, b) => b.updated - a.updated), settings }
}
export async function saveSettings(s: Settings) {
  const box = await C.sealJson(K(), s, 'settings')
  await db.write(o => o('items').put({ id: 'settings', ...box }))
}
export async function saveItem(item: Item, file?: File) {
  const meta = await C.sealJson(K(), item, 'item:' + item.id)
  const body = file && await C.seal(K(), await file.arrayBuffer(), 'file:' + item.id)
  await db.write(o => {
    o('items').put({ id: item.id, ...meta })
    if (body) o('blobs').put({ id: item.id, ...body })
  })
}
export const removeItem = (id: string) => db.write(o => { o('items').delete(id); o('blobs').delete(id) })
export async function readFile(item: Item) {
  const r = await db.getBlob(item.id)
  if (!r) throw new Error('This file is missing from the sandook.')
  return new Blob([await C.open(K(), r, 'file:' + item.id)], { type: item.mime || 'application/octet-stream' })
}
export const erase = async () => { await db.write(o => { o('vault').clear(); o('items').clear(); o('blobs').clear() }); lock() }

export async function makeThumb(file: File) {
  if (!file.type.startsWith('image/')) return undefined
  try {
    const bmp = await createImageBitmap(file)
    const k = 160 / Math.min(bmp.width, bmp.height), c = document.createElement('canvas')
    c.width = c.height = 160
    const x = c.getContext('2d')!
    x.fillStyle = '#fff'; x.fillRect(0, 0, 160, 160)
    x.drawImage(bmp, (160 - bmp.width * k) / 2, (160 - bmp.height * k) / 2, bmp.width * k, bmp.height * k)
    bmp.close()
    return c.toDataURL('image/jpeg', .7)
  } catch { return undefined }
}

// ---------- Backup file ----------
// MAGIC, then blocks of: 4-byte length + JSON header, followed by the encrypted bytes.
// Contents stay encrypted; the file opens with the password or recovery key.
const MAGIC = 'SAFESANDOOK1\n'
const hex = (u: Uint8Array) => [...u].map(x => x.toString(16).padStart(2, '0')).join('')
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], x => parseInt(x, 16))
const boxOut = (x: Box) => ({ iv: hex(x.iv), ct: hex(new Uint8Array(x.ct)) })
const boxIn = (x: { iv: string; ct: string }): Box => ({ iv: unhex(x.iv), ct: unhex(x.ct).buffer as ArrayBuffer })

export async function makeBackup() {
  const h = (await db.getHeader())!
  const parts: BlobPart[] = [MAGIC]
  const block = (head: object, body?: ArrayBuffer) => {
    const j = new TextEncoder().encode(JSON.stringify(head)), n = new DataView(new ArrayBuffer(4))
    n.setUint32(0, j.length)
    parts.push(n.buffer, j)
    if (body) parts.push(new Blob([body]))
  }
  const items = await db.allItems(), ids = await db.blobIds()
  block({ v: 1, kdf: h.kdf, salt: hex(h.salt), byPassword: boxOut(h.byPassword), byRecovery: boxOut(h.byRecovery), records: items.length + ids.length })
  for (const r of items) block({ s: 'items', id: r.id, iv: hex(r.iv), n: r.ct.byteLength }, r.ct)
  for (const id of ids) { const r = (await db.getBlob(id))!; block({ s: 'blobs', id, iv: hex(r.iv), n: r.ct.byteLength }, r.ct) }
  return new Blob(parts, { type: 'application/octet-stream' })
}

/** Checks the whole file opens correctly before anything is written. */
export async function restore(file: Blob, secret: string, how: 'password' | 'recovery') {
  let at = 0
  const take = async (n: number) => {
    if (n < 0 || at + n > file.size) throw new Error('This backup file is incomplete.')
    const x = await file.slice(at, at + n).arrayBuffer(); at += n; return x
  }
  const head = async () => {
    const n = new DataView(await take(4)).getUint32(0)
    if (n > 1e5) throw new Error('This backup file is damaged.')
    return JSON.parse(new TextDecoder().decode(await take(n)))
  }
  if (file.size < 20 || new TextDecoder().decode(await take(MAGIC.length)) !== MAGIC) throw new Error('This is not a SafeSandook backup file.')
  const j = await head()
  if (j.kdf.m > 262144 || j.kdf.t > 10 || j.kdf.p > 4) throw new Error('This backup file is damaged.')
  const header: VaultHeader = { v: 1, kdf: j.kdf, salt: unhex(j.salt), byPassword: boxIn(j.byPassword), byRecovery: boxIn(j.byRecovery) }
  let k: CryptoKey
  try { k = await C.unlockKey(header, secret, how) }
  catch { throw new Error(how === 'password' ? 'Wrong password for this backup.' : 'Wrong recovery key for this backup.') }
  const label = (s: string, id: string) => s === 'blobs' ? 'file:' + id : id === 'settings' ? 'settings' : 'item:' + id
  const recs: { s: 'items' | 'blobs'; r: Rec }[] = []
  for (let i = 0; i < j.records; i++) {
    const x = await head()
    if ((x.s !== 'items' && x.s !== 'blobs') || typeof x.id !== 'string') throw new Error('This backup file is damaged.')
    const r: Rec = { id: x.id, iv: unhex(x.iv), ct: await take(x.n) }
    try { await C.open(k, r, label(x.s, r.id)) } catch { throw new Error('This backup file is damaged.') }
    recs.push({ s: x.s, r })
  }

  // Empty phone: take the backup as it is, with its password and recovery key.
  if (!await hasVault()) {
    await db.write(o => {
      o('vault').add(header, 'main')
      for (const { s, r } of recs) o(s).put(r)
    })
    key = k
    await navigator.storage?.persist?.().catch(() => false)
    return recs.filter(x => x.s === 'items' && x.r.id !== 'settings').length
  }

  // Phone already has files: add to them. The newer copy of an item wins and nothing is deleted.
  const mine = await load(), have = new Map(mine.items.map(i => [i.id, i]))
  const out: { s: 'items' | 'blobs'; r: Rec }[] = []
  let added = 0, settings = mine.settings
  for (const { s, r } of recs) {
    if (r.id === 'settings') {
      const theirs = await C.openJson(k, r, 'settings') as Settings
      const extra = theirs.folders.filter(f => !settings.folders.some(m => m.id === f.id))
      if (extra.length) settings = { ...settings, folders: [...settings.folders, ...extra] }
      continue
    }
    const old = have.get(r.id)
    if (s === 'items') {
      const item = await C.openJson(k, r, label(s, r.id)) as Item
      if (old && old.updated >= item.updated) continue
      if (!old) added++
      out.push({ s, r: { id: r.id, ...await C.sealJson(K(), item, label(s, r.id)) } })
    } else if (!old) {
      out.push({ s, r: { id: r.id, ...await C.seal(K(), await C.open(k, r, label(s, r.id)), label(s, r.id)) } })
    }
  }
  const box = await C.sealJson(K(), settings, 'settings')
  await db.write(o => {
    o('items').put({ id: 'settings', ...box })
    for (const { s, r } of out) o(s).put(r)
  })
  return added
}

export function daysLeft(expiry: string) {
  const [y, m, d] = expiry.split('-').map(Number), n = new Date()
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5)
}
