// The few things that differ between the Android app and the browser.
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { Item } from './vault'

export const isApp = Capacitor.isNativePlatform()
const TEMP = 'outbox'

/** Unlocked copies made for sharing are removed the next time the app starts. */
export const cleanTemp = async () => {
  if (isApp) await Filesystem.rmdir({ path: TEMP, directory: Directory.Cache, recursive: true }).catch(() => {})
}
const b64 = (x: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok((r.result as string).split(',')[1] ?? ''); r.onerror = () => no(r.error)
  r.readAsDataURL(x)
})

/** Returns false if the person closed the share sheet. */
export async function handOut(blob: Blob, name: string) {
  const safe = name.replace(/[\\/:*?"<>|]/g, '_')
  if (!isApp) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = safe; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    return true
  }
  const path = `${TEMP}/${safe}`, STEP = 3 * 1024 * 1024 // multiple of 3 keeps base64 pieces valid
  await Filesystem.writeFile({ path, directory: Directory.Cache, data: await b64(blob.slice(0, STEP)), recursive: true })
  for (let i = STEP; i < blob.size; i += STEP)
    await Filesystem.appendFile({ path, directory: Directory.Cache, data: await b64(blob.slice(i, i + STEP)) })
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
  try { await Share.share({ files: [uri], dialogTitle: 'Save or send' }); return true } catch { return false }
}

/** Reminders 30, 7 and 1 day before expiry at 10 am. The text never names the document. */
export async function scheduleReminders(items: Item[]) {
  if (!isApp) return
  try {
    const old = await LocalNotifications.getPending()
    if (old.notifications.length) await LocalNotifications.cancel({ notifications: old.notifications.map(n => ({ id: n.id })) })
    const list = items.filter(i => i.expiry).flatMap(i => [30, 7, 1].map(d => {
      const [y, m, day] = i.expiry.split('-').map(Number)
      return { at: new Date(y, m - 1, day - d, 10), d }
    })).filter(x => x.at.getTime() > Date.now()).sort((a, b) => +a.at - +b.at).slice(0, 60)
    if (!list.length) return
    if ((await LocalNotifications.requestPermissions()).display !== 'granted') return
    await LocalNotifications.schedule({
      notifications: list.map((x, i) => ({
        id: i + 1, title: 'SafeSandook', schedule: { at: x.at, allowWhileIdle: true },
        body: `Something in your sandook expires in ${x.d} day${x.d > 1 ? 's' : ''}. Open to check.`,
      })),
    })
  } catch (e) { console.warn('Reminders not set', e) }
}

// ---------- App limits (Android only) ----------
export type PhoneApp = { pkg: string; name: string; icon: string }
/** Both times are in minutes, for today. */
export type Limit = PhoneApp & { minutes: number; used: number }
export type LimitStatus = { usage: boolean; overlay: boolean; battery: boolean; limits: Limit[] }
export const AppLimits = registerPlugin<{
  status(): Promise<LimitStatus>
  apps(): Promise<{ apps: PhoneApp[] }>
  /** 0 minutes removes the limit. */
  setLimit(x: { pkg: string; minutes: number }): Promise<void>
  clear(): Promise<void>
  openSettings(x: { which: 'usage' | 'overlay' | 'battery' }): Promise<void>
}>('AppLimits')
export const clearLimits = async () => { if (isApp) await AppLimits.clear() }
/** The limits work without it, but the "App limits are on" notice stays hidden. */
export const askNotifications = () => LocalNotifications.requestPermissions().catch(() => {})
