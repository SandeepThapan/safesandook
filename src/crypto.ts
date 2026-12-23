// All encryption uses the browser's built-in Web Crypto (AES-256-GCM).
// The password is stretched with Argon2id, so guessing it is slow.
import { argon2id } from 'hash-wasm'

export type Box = { iv: Uint8Array; ct: ArrayBuffer }
export type Kdf = { m: number; t: number; p: number }
export type VaultHeader = { v: 1; kdf: Kdf; salt: Uint8Array; byPassword: Box; byRecovery: Box }

const KDF: Kdf = { m: 65536, t: 3, p: 1 }
const enc = new TextEncoder(), dec = new TextDecoder()
const b = (x: unknown) => x as BufferSource
export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

const importKey = (raw: Uint8Array) =>
  crypto.subtle.importKey('raw', b(raw), 'AES-GCM', false, ['encrypt', 'decrypt'])

export async function seal(key: CryptoKey, data: BufferSource, label: string): Promise<Box> {
  const iv = random(12)
  return { iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv: b(iv), additionalData: b(enc.encode(label)) }, key, data) }
}
export const open = (key: CryptoKey, box: Box, label: string) =>
  crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(box.iv), additionalData: b(enc.encode(label)) }, key, box.ct)

export const sealJson = (key: CryptoKey, v: unknown, label: string) => seal(key, b(enc.encode(JSON.stringify(v))), label)
export const openJson = async (key: CryptoKey, box: Box, label: string) => JSON.parse(dec.decode(await open(key, box, label)))

async function passwordKey(password: string, salt: Uint8Array, k: Kdf) {
  return importKey(await argon2id({
    password: password.normalize('NFKC'), salt, memorySize: k.m, iterations: k.t, parallelism: k.p, hashLength: 32, outputType: 'binary',
  }))
}

// Recovery key: 160 random bits, written without 0/1/8/9 look-alikes.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function newRecoveryKey() {
  let bits = '', out = ''
  for (const x of random(20)) bits += x.toString(2).padStart(8, '0')
  for (let i = 0; i < 160; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]
  return out.match(/.{4}/g)!.join('-')
}
async function recoveryKeyToKey(text: string) {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, '')
  return importKey(new Uint8Array(await crypto.subtle.digest('SHA-256', b(enc.encode('safesandook-recovery:' + clean)))))
}

export async function createVault(password: string) {
  const raw = random(32), salt = random(16), recovery = newRecoveryKey()
  const header: VaultHeader = {
    v: 1, kdf: KDF, salt,
    byPassword: await seal(await passwordKey(password, salt, KDF), b(raw), 'vault-key'),
    byRecovery: await seal(await recoveryKeyToKey(recovery), b(raw), 'vault-key'),
  }
  const key = await importKey(raw)
  raw.fill(0)
  return { header, key, recovery }
}

async function unwrap(h: VaultHeader, secret: string, how: 'password' | 'recovery') {
  const k = how === 'password' ? await passwordKey(secret, h.salt, h.kdf) : await recoveryKeyToKey(secret)
  return new Uint8Array(await open(k, how === 'password' ? h.byPassword : h.byRecovery, 'vault-key'))
}
/** Throws when the password or recovery key is wrong. */
export async function unlockKey(h: VaultHeader, secret: string, how: 'password' | 'recovery') {
  const raw = await unwrap(h, secret, how)
  const key = await importKey(raw)
  raw.fill(0)
  return key
}
/** Changes the password without touching saved files. */
export async function rewrap(h: VaultHeader, secret: string, how: 'password' | 'recovery', newPassword: string): Promise<VaultHeader> {
  const raw = await unwrap(h, secret, how), salt = random(16)
  const next = { ...h, kdf: KDF, salt, byPassword: await seal(await passwordKey(newPassword, salt, KDF), b(raw), 'vault-key') }
  raw.fill(0)
  return next
}
/** Replaces the recovery key. The old one stops working on this phone. */
export async function newRecovery(h: VaultHeader, password: string) {
  const raw = await unwrap(h, password, 'password'), recovery = newRecoveryKey()
  const header: VaultHeader = { ...h, byRecovery: await seal(await recoveryKeyToKey(recovery), b(raw), 'vault-key') }
  raw.fill(0)
  return { header, recovery }
}
