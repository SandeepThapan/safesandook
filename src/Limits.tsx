import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { checkPassword } from './vault'
import { AppLimits, askNotifications, isApp, type Limit, type LimitStatus, type PhoneApp } from './native'
import { Choices, Field, Header, Icon, Password, Sheet } from './ui'

const errText = (e: unknown) => (e as Error)?.message || 'Something went wrong. Try again.'
const time = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`

/** Daily time limits for other apps. Android does the counting and locking; this is only the screen. */
export default function Limits({ onBack, say, goingOutside }: { onBack: () => void; say: (t: string) => void; goingOutside: () => void }) {
  const [st, setSt] = useState<LimitStatus>(), [err, setErr] = useState('')
  const [apps, setApps] = useState<PhoneApp[]>(), [picking, setPicking] = useState(false), [q, setQ] = useState('')
  const [edit, setEdit] = useState<PhoneApp & Partial<Limit>>()

  const refresh = useCallback(async () => {
    if (isApp) try { setSt(await AppLimits.status()) } catch (e) { setErr(errText(e)) }
  }, [])
  useEffect(() => {
    refresh()
    const vis = () => { if (!document.hidden) refresh() }
    const timer = setInterval(vis, 30000)
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', vis) }
  }, [refresh])

  if (!isApp) return <div className="screen"><Header title="App limits" onBack={onBack} />
    <main className="pad"><p>App limits work only in the Android app. A browser cannot see or lock other apps.</p></main></div>

  const open = async (which: 'usage' | 'overlay' | 'battery') => {
    goingOutside(); setErr('')
    try { await AppLimits.openSettings({ which }) } catch (e) { setErr(errText(e)) }
  }
  const pick = async () => {
    setPicking(true); setQ(''); setErr('')
    try { setApps((await AppLimits.apps()).apps.sort((a, b) => a.name.localeCompare(b.name))) } catch (e) { setPicking(false); setErr(errText(e)) }
  }
  const step = (which: 'usage' | 'overlay' | 'battery', name: string, info: string) =>
    <button type="button" className="chooser" onClick={() => open(which)}><span><b>{name}</b><br />{info}</span><em>Allow</em></button>
  const ready = st?.usage && st.overlay
  const found = apps?.filter(a => !st?.limits.some(l => l.pkg === a.pkg) && a.name.toLowerCase().includes(q.trim().toLowerCase()))

  return <div className="screen"><Header title="App limits" onBack={onBack} />
    <main className="pad"><p>Choose how long an app can be used each day. When the time is used up, it stays locked until midnight.</p>
      {err && <p role="alert" className="bad">{err}</p>}
      {st && !ready && <div className="step"><h2>Allow these first</h2>
        {!st.usage && step('usage', 'Usage access', 'To count how long an app is open')}
        {!st.overlay && step('overlay', 'Display over other apps', 'To show the lock screen')}
        <p className="quiet">Is the switch grey, or does Android say “Restricted setting”? Open <button type="button" className="red" onClick={() => open('battery')}><b>App info</b></button>, tap the three dots at the top, choose “Allow restricted settings”, then try again.</p></div>}
      {st && ready && !st.battery && <div className="step">{step('battery', 'Keep it running', 'In App info, open Battery and choose Unrestricted. On Xiaomi, Oppo, Vivo and Realme, turn on Autostart too.')}</div>}
      {st && (st.limits.length ? <div className="rows">{[...st.limits].sort((a, b) => a.name.localeCompare(b.name)).map(l => <button className="app" key={l.pkg} onClick={() => setEdit(l)}>
        {l.icon && <img src={l.icon} alt="" />}
        <span className="two"><b>{l.name}</b><span className={ready && l.used >= l.minutes ? 'bad' : ''}>{!ready ? `${time(l.minutes)} a day, not working yet` : l.used >= l.minutes ? `Locked until midnight, limit ${time(l.minutes)}` : `${time(l.used)} of ${time(l.minutes)} used today`}</span>
          {ready && <span className={l.used >= l.minutes ? 'meter full' : 'meter'} aria-hidden="true"><i style={{ width: `${Math.min(100, l.used / l.minutes * 100)}%` }} /></span>}</span>
        <Icon name="next" size={18} /></button>)}</div> : ready && <p className="quiet">No limits yet.</p>)}
    </main>
    <footer><button className="main" disabled={!ready} onClick={pick}><Icon name="plus" />Limit an app</button></footer>
    {picking && <Sheet title="Which app?" onClose={() => setPicking(false)}>
      <Field label="Search" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" />
      {!found ? <p className="quiet">Loading your apps…</p> : <ul className="applist">{found.map(a => <li key={a.pkg}><button onClick={() => { setPicking(false); setEdit(a) }}>{a.icon && <img src={a.icon} alt="" />}{a.name}</button></li>)}
        {!found.length && <li className="quiet">No app found.</li>}</ul>}
      <button className="plain" onClick={() => setPicking(false)}>Cancel</button></Sheet>}
    {edit && <EditLimit key={edit.pkg} app={edit} onClose={() => setEdit(undefined)} onDone={async t => { setEdit(undefined); say(t); await refresh() }} />}</div>
}

/** A new limit saves straight away. Changing or removing one needs the password. */
function EditLimit({ app, onClose, onDone }: { app: PhoneApp & Partial<Limit>; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  const old = app.minutes
  const [mins, setMins] = useState(String(old ?? 60)), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const n = Number(mins), valid = Number.isInteger(n) && n >= 1 && n <= 1440
  const save = async (minutes: number) => {
    if (busy) return
    setBusy(true); setErr('')
    await new Promise(r => setTimeout(r, 40)) // show "Saving…" before the slow password check
    if (old) try { await checkPassword(pw) } catch { setErr('Wrong password. Nothing was changed.'); setBusy(false); return }
    try {
      await AppLimits.setLimit({ pkg: app.pkg, minutes })
      if (!old) await askNotifications()
      await onDone(minutes ? `${app.name}: ${time(minutes)} a day` : `Limit removed from ${app.name}`)
    } catch (e) { setErr(errText(e)); setBusy(false) }
  }
  return <Sheet title={app.name} onClose={onClose}><form onSubmit={(e: FormEvent) => { e.preventDefault(); if (valid) save(n) }}>
    <Choices label="Time allowed each day" value={n} options={[[15, '15 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours']]} onPick={v => setMins(String(v))} />
    <Field label="Or type the minutes" type="number" inputMode="numeric" min={1} max={1440} value={mins} onChange={e => setMins(e.target.value)} hint="Time already used today counts too." />
    {old && <Password label="Enter your password to change this limit" value={pw} onValue={setPw} />}
    {err && <p role="alert" className="bad">{err}</p>}
    <button className="main" disabled={busy || !valid || (!!old && (!pw || n === old))}>{busy ? 'Saving…' : old ? 'Save change' : 'Start limit'}</button>
    {old && <button type="button" className="plain red" disabled={busy || !pw} onClick={() => save(0)}>Remove limit</button>}
    <button type="button" className="plain" onClick={onClose}>Cancel</button></form></Sheet>
}
