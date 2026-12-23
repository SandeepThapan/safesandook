import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { App as Phone } from '@capacitor/app'
import * as V from './vault'
import type { Item, Settings } from './vault'
import { clearLimits, handOut, isApp, scheduleReminders } from './native'
import { Choices, Field, Header, Icon, NewPassword, Password, Sheet, fmtDate, fmtSize } from './ui'
import Viewer from './Viewer'
import Limits from './Limits'

type Route = { at: 'home' | 'folder' | 'doc' | 'add' | 'edit' | 'backup' | 'restore' | 'settings' | 'password' | 'recovery' | 'folders' | 'limits'; id?: string }
type Phase = 'loading' | 'setup' | 'restore' | 'key' | 'unlock' | 'forgot' | 'open' | 'broken'
type Theme = 'phone' | 'light' | 'dark'

const HOME: Route = { at: 'home' }
const errText = (e: unknown) => (e as Error)?.name === 'QuotaExceededError' ? 'This phone is out of space. Free some space and try again.' : (e as Error)?.message || 'Something went wrong. Try again.'
/** Lets the screen show "Opening…" before the slow password check starts. */
const breathe = () => new Promise(r => setTimeout(r, 40))
/** Camera, file picker and share sheet hide the app for a moment. Don't lock during that. */
let busyOutside = 0
const goingOutside = () => { busyOutside = Date.now() }

const readTheme = (): Theme => { try { return (localStorage.getItem('theme') as Theme) || 'phone' } catch { return 'phone' } }
function applyTheme(t: Theme) {
  try { localStorage.setItem('theme', t) } catch { /* private mode */ }
  if (t === 'phone') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = t
}
applyTheme(readTheme())

const expiryText = (d: number) => d < -1 ? `Expired ${-d} days ago` : d === -1 ? 'Expired yesterday' : d === 0 ? 'Expires today' : d === 1 ? 'Expires tomorrow' : `Expires in ${d} days`
const kindText = (i: Item) => i.kind === 'note' ? 'Note' : `${i.mime?.startsWith('image/') ? 'Photo' : (i.name?.split('.').pop() || 'File').slice(0, 5).toUpperCase()}, ${fmtSize(i.size)}`

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [route, setRoute] = useState<Route>(HOME)
  const [items, setItems] = useState<Item[]>([])
  const [settings, setSettings] = useState<Settings>()
  const [key, setKey] = useState('')
  const [toast, setToast] = useState('')

  const say = useCallback((t: string) => setToast(t), [])
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t) } }, [toast])

  const go = (r: Route) => { history.pushState(r, ''); setRoute(r); scrollTo(0, 0) }
  const back = () => history.back()
  const reload = async () => {
    const d = await V.load()
    setItems(d.items); setSettings(d.settings); scheduleReminders(d.items)
  }
  const enter = async () => { await reload(); history.replaceState(HOME, ''); setRoute(HOME); setPhase('open') }
  const lock = useCallback(() => {
    V.lock(); setItems([]); setSettings(undefined); setKey(''); setRoute(HOME); history.replaceState(HOME, ''); setPhase('unlock')
  }, [])

  useEffect(() => {
    V.hasVault().then(y => setPhase(y ? 'unlock' : 'setup'), () => setPhase('broken'))
    const pop = (e: PopStateEvent) => { setRoute(e.state?.at ? e.state : HOME); scrollTo(0, 0) }
    addEventListener('popstate', pop)
    const l = isApp ? Phone.addListener('backButton', ({ canGoBack }) => { if (canGoBack && history.state?.at !== 'home') history.back(); else Phone.minimizeApp() }) : null
    return () => { removeEventListener('popstate', pop); l?.then(x => x.remove()) }
  }, [])

  // Auto-lock: after leaving the app, and after a long time without touching it.
  const mins = settings?.lockMinutes ?? 1
  useEffect(() => {
    if (phase !== 'open') return
    let left = 0, used = Date.now(), timer: ReturnType<typeof setTimeout> | undefined
    const limit = () => (Date.now() - busyOutside < 5 * 6e4 ? Math.max(mins, 5) : mins) * 6e4
    const vis = () => {
      clearTimeout(timer)
      if (document.hidden) { left = Date.now(); const l = limit(); if (l) timer = setTimeout(lock, l); else lock() }
      else { if (left && Date.now() - left >= limit()) lock(); left = 0; used = Date.now(); busyOutside = 0 }
    }
    const touch = () => { used = Date.now() }
    const idle = setInterval(() => { if (Date.now() - used > Math.max(mins, 5) * 6e4) lock() }, 15000)
    document.addEventListener('visibilitychange', vis)
    for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, touch, { passive: true, capture: true })
    return () => {
      clearTimeout(timer); clearInterval(idle); document.removeEventListener('visibilitychange', vis)
      for (const e of ['pointerdown', 'keydown', 'scroll']) removeEventListener(e, touch, { capture: true })
    }
  }, [phase, mins, lock])

  const saveSettings = async (s: Settings) => { await V.saveSettings(s); setSettings(s) }
  const pending = items.filter(i => i.updated > (settings?.lastBackup ?? 0)).length
  const folderName = (id?: string) => settings?.folders.find(f => f.id === id)?.name ?? 'Other'
  const item = items.find(i => i.id === route.id)

  let screen: ReactNode = null
  if (phase === 'broken') screen = <main className="pad"><h1>This browser cannot save files</h1><p>Private mode or blocked storage stops SafeSandook from working. Open it in a normal window.</p></main>
  else if (phase === 'setup') screen = <Setup onKey={k => { setKey(k); setPhase('key') }} onRestore={() => setPhase('restore')} />
  else if (phase === 'restore') screen = <Restore onBack={() => setPhase('setup')} onDone={async n => { await enter(); say(`Restored ${n} items`) }} />
  else if (phase === 'key') screen = <RecoveryKey value={key} button="Open my sandook" onDone={async () => { setKey(''); await enter() }} />
  else if (phase === 'unlock') screen = <Unlock onOpen={enter} onForgot={() => setPhase('forgot')} />
  else if (phase === 'forgot') screen = <Forgot onBack={() => setPhase('unlock')} onOpen={async () => { await enter(); say('Password changed') }} />
  else if (phase === 'open' && settings) switch (route.at) {
    case 'folder': screen = <FolderScreen key={route.id} name={folderName(route.id)} items={items.filter(i => i.folder === route.id)} onBack={back} go={go} id={route.id!} />; break
    case 'doc': screen = item ? <Doc key={item.id} item={item} folder={folderName(item.folder)} onBack={back} go={go} say={say} onDelete={async () => { await V.removeItem(item.id); await reload(); back(); say('Deleted') }} /> : <Gone onBack={back} />; break
    case 'add': case 'edit':
      screen = route.at === 'edit' && !item ? <Gone onBack={back} />
        : <Editor key={route.at + route.id} item={route.at === 'edit' ? item : undefined} folder={route.id} settings={settings} onBack={back} onSaved={async n => { await reload(); back(); say(n > 1 ? `Saved ${n} files` : 'Saved') }} />; break
    case 'backup': screen = <Backup items={items} settings={settings} pending={pending} onBack={back} go={go} onDone={async at => { await saveSettings({ ...settings, lastBackup: at }); say('Backup file made. Check that it is where you want it.') }} />; break
    case 'restore': screen = <Restore merge onBack={back} onDone={async n => { await reload(); back(); say(n ? `Added ${n} items` : 'Everything was already here') }} />; break
    case 'settings': screen = <SettingsScreen settings={settings} items={items} pending={pending} onBack={back} go={go} save={saveSettings} onErase={async () => { await V.erase(); await clearLimits(); await scheduleReminders([]); lock(); setPhase('setup') }} />; break
    case 'password': screen = <ChangePassword onBack={back} onDone={() => { back(); say('Password changed') }} />; break
    case 'recovery': screen = <NewKey onBack={back} />; break
    case 'folders': screen = <Folders items={items} settings={settings} onBack={back} save={saveSettings} reload={reload} />; break
    case 'limits': screen = <Limits onBack={back} say={say} goingOutside={goingOutside} />; break
    default: screen = <Home items={items} settings={settings} pending={pending} go={go} lock={lock} />
  }
  return <>{screen}{toast && <div className="toast" role="status">{toast}</div>}</>
}

const Gone = ({ onBack }: { onBack: () => void }) => <><Header title="Not found" onBack={onBack} /><main className="pad"><p>This item is no longer in your sandook.</p></main></>

// ---------- Before opening ----------
function Setup({ onKey, onRestore }: { onKey: (k: string) => void; onRestore: () => void }) {
  const [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!pw || busy) return
    setBusy(true); setErr(''); await breathe()
    try { onKey(await V.create(pw)) } catch (x) { setErr(errText(x)); setBusy(false) }
  }
  return <form className="screen" onSubmit={submit}>
    <div className="lid"><h1>Create your password</h1><p>This is the only key to your sandook. It never leaves your phone.</p></div>
    <main className="pad"><NewPassword onReady={setPw} />{err && <p className="bad">{err}</p>}</main>
    <footer><button className="main" disabled={!pw || busy}>{busy ? 'Making your sandook…' : 'Continue'}</button>
      <button type="button" className="plain" onClick={onRestore}>I already have a backup file</button></footer></form>
}

function RecoveryKey({ value, button, onDone }: { value: string; button: string; onDone: () => void }) {
  const [ok, setOk] = useState(false)
  return <div className="screen"><div className="lid"><h1>Write this down</h1><p>Your recovery key opens the sandook if you forget your password.</p></div>
    <main className="pad"><div className="key" data-testid="key">{value.split('-').map((x, i) => <span key={i}>{x}</span>)}</div>
      <p>Keep the paper somewhere safe at home. This key is shown only once.</p>
      <p className="bad">If you lose both the password and this key, nobody can open your files. Not even us.</p>
      <label className="tick"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} />I have written it on paper</label></main>
    <footer><button className="main" disabled={!ok} onClick={onDone}>{button}</button></footer></div>
}

function Unlock({ onOpen, onForgot }: { onOpen: () => Promise<void>; onForgot: () => void }) {
  const [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!pw || busy) return
    setBusy(true); setErr(''); await breathe()
    try { await V.unlock(pw) } catch { setErr('Wrong password. Try again.'); setBusy(false); return }
    try { await onOpen() } catch (x) { V.lock(); setErr(errText(x)); setBusy(false) }
  }
  return <form className="screen unlock" onSubmit={submit}>
    <div className="lid tall"><h1>SafeSandook</h1><p>Your files. Your phone. Only you.</p></div>
    <div className="latch" aria-hidden="true"><svg width="26" height="40" viewBox="0 0 26 40" fill="currentColor"><circle cx="13" cy="12" r="10" /><path d="M10 16h6l4 22H6z" /></svg></div>
    <main className="pad"><Password label="Password" value={pw} onValue={setPw} autoFocus={!isApp} />
      <p role="alert" className="bad">{err}</p>
      <button className="main" disabled={!pw || busy}>{busy ? 'Opening…' : 'Open sandook'}</button>
      <button type="button" className="plain" onClick={onForgot}>Forgot password?</button>
      <p className="quiet mid">Works without internet</p></main></form>
}

function Forgot({ onBack, onOpen }: { onBack: () => void; onOpen: () => Promise<void> }) {
  const [rec, setRec] = useState(''), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!pw || busy) return
    setBusy(true); setErr(''); await breathe()
    try { await V.unlock(rec, 'recovery', pw) } catch { setErr('This recovery key does not match. Check each letter.'); setBusy(false); return }
    await onOpen()
  }
  return <form className="screen" onSubmit={submit}><Header title="Forgot password" onBack={onBack} />
    <main className="pad"><Field label="Recovery key" hint="The key you wrote on paper. Spaces and dashes don't matter." value={rec} onChange={e => setRec(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
      <NewPassword onReady={setPw} />{err && <p role="alert" className="bad">{err}</p>}</main>
    <footer><button className="main" disabled={!pw || !rec || busy}>{busy ? 'Opening…' : 'Set password and open'}</button></footer></form>
}

// ---------- Inside ----------
type Go = { go: (r: Route) => void }
const Thumb = ({ item }: { item: Item }) => item.thumb ? <img className="thumb" src={item.thumb} alt="" /> : <span className="thumb"><Icon name={item.kind === 'note' ? 'note' : 'file'} size={28} /></span>
const List = ({ items, go }: { items: Item[] } & Go) => <ul className="list">{items.map(i => <li key={i.id}><button onClick={() => go({ at: 'doc', id: i.id })}>
  <Thumb item={i} /><span className="two"><b>{i.title}</b><span className={i.expiry && V.daysLeft(i.expiry) <= 30 ? 'bad' : ''}>{kindText(i)}{i.expiry && `, ${V.daysLeft(i.expiry) < 0 ? 'expired' : 'expires'} ${fmtDate(i.expiry)}`}</span></span><Icon name="next" size={20} /></button></li>)}</ul>

function Home({ items, settings, pending, go, lock }: { items: Item[]; settings: Settings; pending: number; lock: () => void } & Go) {
  const [q, setQ] = useState('')
  const soon = items.filter(i => i.expiry && V.daysLeft(i.expiry) <= 30).sort((a, b) => a.expiry.localeCompare(b.expiry))
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return items.filter(i => { const t = [i.title, i.note, i.name, settings.folders.find(f => f.id === i.folder)?.name].join(' ').toLowerCase(); return words.every(w => t.includes(w)) })
  }, [q, items, settings])
  return <div className="screen home">
    <div className="lid"><div className="row"><h1>SafeSandook</h1><button className="icon round" aria-label="Settings" onClick={() => go({ at: 'settings' })}><Icon name="settings" size={21} /></button>
      <button className="icon round" aria-label="Lock now" onClick={lock}><Icon name="lock" size={21} /></button></div>
      <label className="search"><Icon name="search" size={20} /><input type="search" aria-label="Search your sandook" placeholder="Search your sandook" value={q} onChange={e => setQ(e.target.value)} /></label></div>
    <div className="latch small" aria-hidden="true"><i /></div>
    <main className="pad">{q.trim() ? <><p className="quiet" role="status">{found.length ? `${found.length} found` : 'Nothing found. Try another word.'}</p><List items={found} go={go} /></> : <>
      {soon.slice(0, 3).map(i => <button className="due" key={i.id} onClick={() => go({ at: 'doc', id: i.id })}><Icon name="clock" /><span className="two"><b>{i.title}</b><span className="bad">{expiryText(V.daysLeft(i.expiry))}</span></span><em>View</em></button>)}
      {soon.length > 3 && <p className="quiet">{soon.length - 3} more expiring soon</p>}
      <nav className="trays" aria-label="Folders">{settings.folders.map(f => <button key={f.id} onClick={() => go({ at: 'folder', id: f.id })}><Icon name={f.id} size={27} /><span><b>{f.name}</b><span>{items.filter(i => i.folder === f.id).length}</span></span></button>)}</nav>
      {items.length === 0 ? <p className="quiet">Your sandook is empty. Add a photo, file or note to start.</p>
        : pending > 0 ? <button className="due" onClick={() => go({ at: 'backup' })}><span className="two">{pending} {pending === 1 ? 'item' : 'items'} not backed up</span><em>Back up</em></button>
        : <p className="quiet">Everything is backed up</p>}</>}
    </main>
    <footer><button className="main" onClick={() => go({ at: 'add', id: 'other' })}><Icon name="plus" />Add to sandook</button></footer></div>
}

function FolderScreen({ id, name, items, onBack, go }: { id: string; name: string; items: Item[]; onBack: () => void } & Go) {
  return <div className="screen"><Header title={name} onBack={onBack}><span>{items.length} {items.length === 1 ? 'item' : 'items'}</span></Header>
    <main className="pad">{items.length ? <List items={items} go={go} /> : <p className="quiet">Nothing in {name} yet.</p>}</main>
    <footer><button className="main" onClick={() => go({ at: 'add', id })}><Icon name="plus" />Add to {name}</button></footer></div>
}

function Doc({ item, folder, onBack, go, say, onDelete }: { item: Item; folder: string; onBack: () => void; say: (t: string) => void; onDelete: () => Promise<void> } & Go) {
  const [sheet, setSheet] = useState<'' | 'delete' | 'share'>(''), [busy, setBusy] = useState(false)
  const left = item.expiry ? V.daysLeft(item.expiry) : 99
  const share = async () => {
    setBusy(true); goingOutside()
    try {
      const blob = item.kind === 'note' ? new Blob([`${item.title}\n\n${item.note}`], { type: 'text/plain' }) : await V.readFile(item)
      await handOut(blob, item.kind === 'note' ? item.title + '.txt' : item.name || item.title)
      setSheet('')
    } catch (e) { say(errText(e)) }
    setBusy(false)
  }
  return <div className="screen"><Header title={item.title} onBack={onBack} />
    {item.kind === 'file' && <Viewer item={item} />}
    <main className="pad">{item.kind === 'note' && <p className="note">{item.note || 'This note is empty.'}</p>}
      <dl>{item.expiry && <div><dt>{left < 0 ? 'Expired' : 'Expires'}</dt><dd className={left <= 30 ? 'bad' : ''}>{fmtDate(item.expiry)}{left >= 0 && left <= 30 && `, ${left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`}`}</dd></div>}
        <div><dt>Folder</dt><dd>{folder}</dd></div>
        {item.kind === 'file' && <div><dt>File</dt><dd>{kindText(item)}</dd></div>}
        {item.kind === 'file' && item.note && <div><dt>Note</dt><dd>{item.note}</dd></div>}
        <div><dt>Saved</dt><dd>{fmtDate(item.created)}</dd></div></dl></main>
    <footer className="three"><button className="main" onClick={() => setSheet('share')}>{isApp ? 'Share' : 'Download'}</button><button className="line" onClick={() => go({ at: 'edit', id: item.id })}>Edit</button><button className="line red" onClick={() => setSheet('delete')}>Delete</button></footer>
    {sheet === 'delete' && <Sheet title={`Delete ${item.title}?`} onClose={() => setSheet('')}><p>It will be removed from this phone for good. Old backup files may still have it.</p>
      <button className="main danger" disabled={busy} onClick={async () => { setBusy(true); try { await onDelete() } catch (e) { say(errText(e)); setBusy(false) } }}>Delete</button><button className="plain" autoFocus onClick={() => setSheet('')}>Keep it</button></Sheet>}
    {sheet === 'share' && <Sheet title={isApp ? 'Share an unlocked copy?' : 'Download an unlocked copy?'} onClose={() => setSheet('')}><p>Anyone who gets this copy can open it without your password.</p>
      <button className="main" disabled={busy} onClick={share}>{busy ? 'Preparing…' : isApp ? 'Choose where to send' : 'Download'}</button><button className="plain" onClick={() => setSheet('')}>Cancel</button></Sheet>}
  </div>
}

function Editor({ item, folder, settings, onBack, onSaved }: { item?: Item; folder?: string; settings: Settings; onBack: () => void; onSaved: (n: number) => Promise<void> }) {
  const [kind, setKind] = useState<'' | 'file' | 'note'>(item?.kind ?? ''), [files, setFiles] = useState<File[]>([])
  const [title, setTitle] = useState(item?.title ?? ''), [note, setNote] = useState(item?.note ?? ''), [expiry, setExpiry] = useState(item?.expiry ?? '')
  const [where, setWhere] = useState(item?.folder ?? folder ?? 'other'), [busy, setBusy] = useState(''), [err, setErr] = useState('')
  const inputs = { camera: useRef<HTMLInputElement>(null), gallery: useRef<HTMLInputElement>(null), file: useRef<HTMLInputElement>(null) }
  const nice = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'File'
  const pick = (which: keyof typeof inputs) => { goingOutside(); inputs[which].current!.value = ''; inputs[which].current!.click() }
  const chosen = (l: FileList | null, camera: boolean) => {
    if (!l?.length) return
    const all = [...l], big = all.filter(f => f.size > V.MAX_FILE), ok = all.filter(f => f.size <= V.MAX_FILE)
    setErr(big.length ? `${big[0].name} is over 100 MB, so it was left out.` : '')
    if (!ok.length) return
    setKind('file'); setFiles(ok)
    setTitle(ok.length === 1 ? camera ? `Photo ${fmtDate(Date.now())}` : nice(ok[0].name) : '')
  }
  const many = files.length > 1
  const ready = !!where && (item || kind === 'note' ? !!title.trim() : files.length > 0 && (many || !!title.trim()))
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!ready || busy) return
    setErr('')
    const now = Date.now(), base = { folder: where, note: note.trim(), expiry, updated: now }
    let done = 0
    try {
      if (item) { setBusy('Saving…'); await V.saveItem({ ...item, ...base, title: title.trim() }); done = 1 }
      else if (kind === 'note') { setBusy('Saving…'); await V.saveItem({ ...base, id: crypto.randomUUID(), kind, title: title.trim(), created: now }); done = 1 }
      else for (const f of files) {
        setBusy(many ? `Saving ${done + 1} of ${files.length}…` : 'Saving…')
        await V.saveItem({ ...base, id: crypto.randomUUID(), kind: 'file', title: many ? nice(f.name) : title.trim(), name: f.name, mime: f.type, size: f.size, thumb: await V.makeThumb(f), created: now }, f)
        done++
      }
      await onSaved(done)
    } catch (x) { setFiles(files.slice(done)); setErr((done ? `${done} saved. ` : '') + errText(x)); setBusy('') }
  }
  const tile = (icon: string, name: string, on: boolean, act: () => void) => <button type="button" aria-pressed={on} onClick={act}><Icon name={icon} size={27} />{name}</button>
  return <form className="screen" onSubmit={submit}><Header title={item ? 'Edit' : 'Add to sandook'} close onBack={onBack} />
    <main className="pad">
      {!item && <><div className="tiles">{tile('camera', 'Camera', false, () => pick('camera'))}{tile('gallery', 'Gallery', false, () => pick('gallery'))}{tile('file', 'File', kind === 'file', () => pick('file'))}{tile('note', 'Note', kind === 'note', () => { setKind('note'); setFiles([]); setTitle('') })}</div>
        <input ref={inputs.camera} hidden type="file" accept="image/*" capture="environment" onChange={e => chosen(e.target.files, true)} />
        <input ref={inputs.gallery} hidden type="file" accept="image/*,video/*" multiple onChange={e => chosen(e.target.files, false)} />
        <input ref={inputs.file} hidden type="file" multiple data-testid="file" onChange={e => chosen(e.target.files, false)} /></>}
      {err && <p role="alert" className="bad">{err}</p>}
      {!kind ? <p className="quiet">Choose what you want to save.</p> : <>
        {files.length > 0 && <p className="picked"><Icon name="file" size={22} />{many ? `${files.length} files, ${fmtSize(files.reduce((a, f) => a + f.size, 0))}. Each keeps its own name.` : `${files[0].name}, ${fmtSize(files[0].size)}`}</p>}
        {!many && <Field label="Name" value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />}
        {kind === 'note' && <div className="field"><label htmlFor="nt">Note</label><textarea id="nt" rows={7} value={note} onChange={e => setNote(e.target.value)} /></div>}
        <div className="field" role="group" aria-label="Folder"><span className="label">Folder</span><div className="pills">{settings.folders.map(f => <button type="button" key={f.id} aria-pressed={f.id === where} onClick={() => setWhere(f.id)}>{f.name}</button>)}</div></div>
        <Field label="Expiry date (optional)" type="date" min="2000-01-01" max="2099-12-31" value={expiry} onChange={e => setExpiry(e.target.value)} hint={isApp ? 'Reminders 30, 7 and 1 day before' : 'Shows on the home screen 30 days before'} />
        {kind === 'file' && <div className="field"><label htmlFor="nt">Note (optional)</label><textarea id="nt" rows={2} value={note} onChange={e => setNote(e.target.value)} /></div>}
        {files.length > 0 && <p className="quiet">The original stays where it was. Delete it there if you want only the locked copy.</p>}</>}
    </main>
    <footer><button className="main" disabled={!ready || !!busy}>{busy || 'Save'}</button></footer></form>
}

function Backup({ items, settings, pending, onBack, go, onDone }: { items: Item[]; settings: Settings; pending: number; onBack: () => void; onDone: (at: number) => Promise<void> } & Go) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const name = `SafeSandook-${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-')}.sandook`
  const make = async () => {
    setBusy(true); setErr('')
    try { const at = Date.now(), file = await V.makeBackup(); goingOutside(); if (await handOut(file, name)) await onDone(at) } catch (e) { setErr(errText(e)) }
    setBusy(false)
  }
  return <div className="screen"><Header title="Backup" onBack={onBack} />
    <main className="pad"><div><h2>Everything in one locked file</h2><p>Photos, files, notes, folders and expiry dates. Keep the file anywhere you like.</p></div>
      <div className="chest"><b>{name}</b><span>{items.length} {items.length === 1 ? 'item' : 'items'}, about {fmtSize(items.reduce((a, i) => a + (i.size ?? 0), 0))}</span></div>
      <dl><div><dt>Last backup</dt><dd>{settings.lastBackup ? fmtDate(settings.lastBackup) : 'Never'}</dd></div><div><dt>Not backed up</dt><dd>{pending} {pending === 1 ? 'item' : 'items'}</dd></div></dl>
      <p>The file opens only with your password or recovery key. Never send the password along with the file.</p>{err && <p className="bad">{err}</p>}</main>
    <footer><button className="main" disabled={busy || !items.length} onClick={make}>{busy ? 'Making the file…' : 'Back up now'}</button><button className="plain" onClick={() => go({ at: 'restore' })}>Restore from a backup file</button></footer></div>
}

function Restore({ merge, onBack, onDone }: { merge?: boolean; onBack: () => void; onDone: (n: number) => Promise<void> }) {
  const [file, setFile] = useState<File>(), [secret, setSecret] = useState(''), [rec, setRec] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!file || !secret || busy) return
    setBusy(true); setErr(''); await breathe()
    try { await onDone(await V.restore(file, secret, rec ? 'recovery' : 'password')) } catch (x) { setErr(errText(x)); setBusy(false) }
  }
  return <form className="screen" onSubmit={submit}><Header title="Restore backup" onBack={onBack} />
    <main className="pad"><div className="step"><h2>1. Choose your backup file</h2>
      <button type="button" className="chooser" onClick={() => { goingOutside(); input.current!.click() }}>{file ? <span><b>{file.name}</b><br />{fmtSize(file.size)}</span> : <span>File name ends with .sandook</span>}<em>{file ? 'Change' : 'Choose'}</em></button>
      <input ref={input} hidden type="file" data-testid="backup" onChange={e => { if (e.target.files?.[0]) { setFile(e.target.files[0]); setErr('') } }} /></div>
      <div className="step"><h2>2. Unlock it</h2>
        {rec ? <Field label="The recovery key you wrote down" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} /> : <Password label="The password you had when you made this backup" value={secret} onValue={setSecret} />}
        <button type="button" className="plain left" onClick={() => { setRec(!rec); setSecret('') }}>{rec ? 'Use password instead' : 'Use recovery key instead'}</button></div>
      {err && <p role="alert" className="bad">{err}</p>}
      <p>{merge ? 'The backup is added to the files already here. Nothing gets deleted, and your password stays the same.' : 'Your sandook will open with the same password as this backup.'}</p></main>
    <footer><button className="main" disabled={!file || !secret || busy}>{busy ? 'Restoring…' : 'Restore everything'}</button></footer></form>
}

function SettingsScreen({ settings, items, pending, onBack, go, save, onErase }: { settings: Settings; items: Item[]; pending: number; onBack: () => void; save: (s: Settings) => Promise<void>; onErase: () => Promise<void> } & Go) {
  const [theme, setTheme] = useState(readTheme), [ask, setAsk] = useState(false), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const row = (name: string, info: string, at: Route['at']) => <button onClick={() => go({ at })}><b>{name}</b><span>{info}<Icon name="next" size={18} /></span></button>
  const erase = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(''); await breathe()
    try { await V.checkPassword(pw) } catch { setErr('Wrong password. Nothing was deleted.'); setBusy(false); return }
    try { await onErase() } catch (x) { setErr(errText(x)); setBusy(false) }
  }
  return <div className="screen"><Header title="Settings" onBack={onBack} />
    <main className="pad"><Choices label="Lock after leaving the app" value={settings.lockMinutes} options={[[0, 'At once'], [1, '1 min'], [5, '5 min'], [15, '15 min']]} onPick={v => save({ ...settings, lockMinutes: v })} />
      <Choices label="Theme" value={theme} options={[['phone', 'Phone'], ['light', 'Light'], ['dark', 'Dark']]} onPick={v => { setTheme(v); applyTheme(v) }} />
      <div className="rows">{row('Change password', '', 'password')}{row('Make a new recovery key', '', 'recovery')}{row('Backup', pending ? `${pending} left` : 'Up to date', 'backup')}{row('Folders', String(settings.folders.length), 'folders')}{row('App limits', '', 'limits')}</div></main>
    <footer><p className="quiet mid">Everything stays on this phone, {fmtSize(items.reduce((a, i) => a + (i.size ?? 0), 0))} used</p><button className="line red" onClick={() => setAsk(true)}>Delete everything</button></footer>
    {ask && <Sheet title={`Delete all ${items.length} items?`} onClose={() => setAsk(false)}><form onSubmit={erase}><p>{pending ? `${pending} ${pending === 1 ? 'item is' : 'items are'} not in any backup. ` : ''}This cannot be undone.</p>
      <Password label="Enter your password to confirm" value={pw} onValue={setPw} />{err && <p role="alert" className="bad">{err}</p>}
      <button className="main danger" disabled={!pw || busy}>{busy ? 'Checking…' : 'Delete everything'}</button><button type="button" className="plain" onClick={() => setAsk(false)}>Keep my files</button></form></Sheet>}</div>
}

function ChangePassword({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [old, setOld] = useState(''), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!pw || busy) return
    setBusy(true); setErr(''); await breathe()
    try { await V.changePassword(old, pw); onDone() } catch { setErr('Your current password is wrong.'); setBusy(false) }
  }
  return <form className="screen" onSubmit={submit}><Header title="Change password" onBack={onBack} />
    <main className="pad"><Password label="Current password" value={old} onValue={setOld} /><NewPassword onReady={setPw} />{err && <p role="alert" className="bad">{err}</p>}
      <p>Old backup files still open with your old password. Make a new backup after this.</p></main>
    <footer><button className="main" disabled={!old || !pw || busy}>{busy ? 'Changing…' : 'Change password'}</button></footer></form>
}

function NewKey({ onBack }: { onBack: () => void }) {
  const [pw, setPw] = useState(''), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  if (key) return <RecoveryKey value={key} button="Done" onDone={onBack} />
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!pw || busy) return
    setBusy(true); setErr(''); await breathe()
    try { setKey(await V.newRecoveryKey(pw)) } catch { setErr('Wrong password.'); setBusy(false) }
  }
  return <form className="screen" onSubmit={submit}><Header title="New recovery key" onBack={onBack} />
    <main className="pad"><p>Your old recovery key stops working on this phone. Old backup files still open with it.</p><Password label="Password" value={pw} onValue={setPw} />{err && <p role="alert" className="bad">{err}</p>}</main>
    <footer><button className="main" disabled={!pw || busy}>{busy ? 'Making the key…' : 'Make a new key'}</button></footer></form>
}

function Folders({ items, settings, onBack, save, reload }: { items: Item[]; settings: Settings; onBack: () => void; save: (s: Settings) => Promise<void>; reload: () => Promise<void> }) {
  const [edit, setEdit] = useState<V.Folder>(), [name, setName] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const isNew = edit && !settings.folders.some(f => f.id === edit.id), inside = items.filter(i => i.folder === edit?.id)
  const start = (f: V.Folder) => { setEdit(f); setName(f.name); setErr('') }
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); setEdit(undefined) } catch (e) { setErr(errText(e)) } setBusy(false) }
  const submit = (e: FormEvent) => {
    e.preventDefault(); const n = name.trim()
    if (!n || !edit) return
    if (settings.folders.some(f => f.id !== edit.id && f.name.toLowerCase() === n.toLowerCase())) return setErr('You already have a folder with this name.')
    run(() => save({ ...settings, folders: isNew ? [...settings.folders, { id: edit.id, name: n }] : settings.folders.map(f => f.id === edit.id ? { ...f, name: n } : f) }))
  }
  const remove = () => run(async () => {
    for (const i of inside) await V.saveItem({ ...i, folder: 'other', updated: Date.now() })
    await save({ ...settings, folders: settings.folders.filter(f => f.id !== edit!.id) }); await reload()
  })
  return <div className="screen"><Header title="Folders" onBack={onBack} />
    <main className="pad"><div className="rows">{settings.folders.map(f => <button key={f.id} onClick={() => start(f)}><b>{f.name}</b><span>{items.filter(i => i.folder === f.id).length}<Icon name="next" size={18} /></span></button>)}</div></main>
    <footer><button className="main" onClick={() => start({ id: crypto.randomUUID(), name: '' })}><Icon name="plus" />New folder</button></footer>
    {edit && <Sheet title={isNew ? 'New folder' : 'Edit folder'} onClose={() => setEdit(undefined)}><form onSubmit={submit}><Field label="Name" value={name} maxLength={24} autoFocus onChange={e => setName(e.target.value)} />{err && <p className="bad">{err}</p>}
      <button className="main" disabled={!name.trim() || busy}>Save</button>
      {!isNew && edit.id !== 'other' && <button type="button" className="plain red" disabled={busy} onClick={remove}>{inside.length ? `Remove folder, move ${inside.length} to Other` : 'Remove folder'}</button>}
      <button type="button" className="plain" onClick={() => setEdit(undefined)}>Cancel</button></form></Sheet>}</div>
}
