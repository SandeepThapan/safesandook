import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'

const PATHS: Record<string, string> = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14',
  lock: 'M4 11h16v10H4zM8 11V7a4 4 0 0 1 8 0v4', clock: 'M12 3a9 9 0 1 0 .1 0M12 7v5l3 2', search: 'M11 4a7 7 0 1 0 .1 0M20 20l-4-4',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.400a2.600 2.600 0 1 0 .1 0M8 14.400a2.600 2.600 0 1 0 .1 0',
  id: 'M3 6h18v13H3zM7 15c0-3 5-3 5 0M9.500 11.200v-.1M15 10h3M15 14h3', bank: 'M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18',
  medical: 'M9 4h6v5h5v6h-5v5H9v-5H4V9h5z', education: 'M2 9l10-5 10 5-10 5zM6 11.500v5c3 3 9 3 12 0v-5M22 9v6',
  vehicle: 'M4 16v-4l2-6h12l2 6v4zM4 12h16M7 16v3M17 16v3', folder: 'M3 6h6l2 3h10v10H3z',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 16.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6', gallery: 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5M16 9v.1',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', note: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
}
export const Icon = ({ name, size = 24, fill }: { name: string; size?: number; fill?: boolean }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name] ?? PATHS.folder} /></svg>
)

export const Header = ({ title, onBack, close, children }: { title: string; onBack: () => void; close?: boolean; children?: ReactNode }) => (
  <header className="bar"><button className="icon" aria-label={close ? 'Close' : 'Back'} onClick={onBack}><Icon name={close ? 'close' : 'back'} /></button>
    <h1>{title}</h1>{children}</header>
)

export function Field({ label, hint, ...p }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label><input id={id} {...p} />{hint && <small>{hint}</small>}</div>
}
export function Password({ label, hint, value, onValue, autoFocus }: { label: string; hint?: string; value: string; onValue: (v: string) => void; autoFocus?: boolean }) {
  const id = useId(), [show, setShow] = useState(false)
  return <div className="field"><label htmlFor={id}>{label}</label>
    <div className="pw"><input id={id} type={show ? 'text' : 'password'} value={value} autoFocus={autoFocus} autoComplete="off" autoCapitalize="none" spellCheck={false}
      onChange={e => onValue(e.target.value)} /><button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div>
    {hint && <small>{hint}</small>}</div>
}
export const Choices = ({ label, options, value, onPick }: { label: string; options: [string | number, string][]; value: string | number; onPick: (v: any) => void }) => (
  <div className="field" role="group" aria-label={label}><span className="label">{label}</span><div className="choices">
    {options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}</div></div>
)
export const Sheet = ({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) => (
  <div className="shade" onClick={e => e.target === e.currentTarget && onClose()} onKeyDown={e => e.key === 'Escape' && onClose()}>
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{children}</div></div>
)
/** Two password boxes. Calls onReady with the password once both match, else ''. */
export function NewPassword({ onReady }: { onReady: (p: string) => void }) {
  const [a, setA] = useState(''), [b, setB] = useState('')
  const problem = (x: string) => x.length < 8 ? 'Password is too short' : /^(.)\1+$|^(12345678|123456789|1234567890|password|password1|qwertyui|abcd1234)$/i.test(x) ? 'This password is too easy to guess' : ''
  const set = (x: string, y: string) => { setA(x); setB(y); onReady(!problem(x) && x === y ? x : '') }
  const msg = !a ? '' : problem(a) || (!b ? '' : a === b ? 'Passwords match' : 'Passwords do not match')
  return <><Password label="New password" value={a} onValue={v => set(v, b)} hint="At least 8 characters. A short sentence is easy to remember." />
    <Password label="Type it again" value={b} onValue={v => set(a, v)} />
    <p role="status" className={msg === 'Passwords match' ? 'good' : 'bad'}>{msg}</p></>
}
export const fmtSize = (n = 0) => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`
export const fmtDate = (s: string | number) => {
  const d = typeof s === 'number' ? new Date(s) : new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8))
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
