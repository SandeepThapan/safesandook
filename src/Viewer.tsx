import { useEffect, useRef, useState } from 'react'
import type { Item } from './vault'
import { readFile } from './vault'
import { Password } from './ui'

const STEP = 10
/** Opens photos, PDFs, text, audio and video inside the app, without internet. */
export default function Viewer({ item }: { item: Item }) {
  const [blob, setBlob] = useState<Blob>(), [url, setUrl] = useState(''), [text, setText] = useState(''), [err, setErr] = useState('')
  const mime = item.mime ?? '', isPdf = mime === 'application/pdf' || /\.pdf$/i.test(item.name ?? '')
  const isText = /^text\/(plain|csv|markdown)|json$/.test(mime) || /\.(txt|csv|md)$/i.test(item.name ?? '')
  useEffect(() => {
    let live = true, u = ''
    readFile(item).then(async b => {
      if (!live) return
      setBlob(b)
      if (isText) setText(await b.slice(0, 200000).text())
      else if (!isPdf) setUrl(u = URL.createObjectURL(b))
    }).catch(e => live && setErr(e.message || 'This file could not be opened.'))
    return () => { live = false; if (u) URL.revokeObjectURL(u) }
  }, [item.id])
  const other = <p className="stage-msg">This type of file opens in another app. Use the button below.</p>
  const fail = () => setErr('This file cannot be shown here. Use the button below to open it in another app.')
  return <div className="stage">{err ? <p className="stage-msg">{err}</p> : !blob ? <p className="stage-msg">Opening…</p>
    : isPdf ? <Pdf blob={blob} /> : isText ? <pre>{text}</pre>
    : !url ? null
    : mime.startsWith('image/') ? <img src={url} alt={item.title} onError={fail} />
    : mime.startsWith('video/') ? <video src={url} controls playsInline onError={fail} />
    : mime.startsWith('audio/') ? <audio src={url} controls onError={fail} /> : other}</div>
}

function Pdf({ blob }: { blob: Blob }) {
  const box = useRef<HTMLDivElement>(null), doc = useRef<any>(null), answer = useRef<(p: string) => void>(undefined)
  const [ask, setAsk] = useState(''), [pw, setPw] = useState(''), [msg, setMsg] = useState('Opening…'), [shown, setShown] = useState(0), [total, setTotal] = useState(0)
  const draw = async (from: number) => {
    const to = Math.min(doc.current.numPages, from + STEP)
    for (let n = from + 1; n <= to; n++) {
      const page = await doc.current.getPage(n), host = box.current
      if (!host) return
      const base = page.getViewport({ scale: 1 }), scale = Math.min(3, host.clientWidth * Math.min(2.5, devicePixelRatio || 1) / base.width)
      const vp = page.getViewport({ scale }), c = document.createElement('canvas')
      c.width = vp.width; c.height = vp.height
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Page ${n}`)
      host.append(c)
      await page.render({ canvas: c, viewport: vp }).promise
    }
    setShown(to)
  }
  useEffect(() => {
    let live = true, task: any
    ;(async () => {
      const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
      const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
      pdf.GlobalWorkerOptions.workerSrc = worker.default
      const at = (d: string) => new URL(`pdfjs/${d}/`, document.baseURI).href
      task = pdf.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), wasmUrl: at('wasm'), standardFontDataUrl: at('standard_fonts'), isEvalSupported: false } as any)
      task.onPassword = (give: (p: string) => void, reason: number) => {
        if (!live) return
        answer.current = give; setMsg(''); setAsk(reason === 2 ? 'Wrong password for this PDF. Try again.' : 'This PDF has its own password.')
      }
      const d = await task.promise
      if (!live) return
      doc.current = d; setAsk(''); setTotal(d.numPages); setMsg('')
      await draw(0)
    })().catch(e => { if (live) { console.warn(e); setAsk(''); setMsg('This PDF could not be opened here. Use the button below to open it in another app.') } })
    return () => { live = false; task?.destroy() }
  }, [blob])
  return <div className="pdf">
    {ask && <form className="card" onSubmit={e => { e.preventDefault(); setAsk(''); setMsg('Opening…'); answer.current?.(pw) }}>
      <p>{ask}</p><Password label="PDF password" value={pw} onValue={setPw} /><button className="main">Open PDF</button></form>}
    {msg && <p className="stage-msg">{msg}</p>}
    <div ref={box} />
    {shown > 0 && shown < total && <button className="plain" onClick={() => draw(shown)}>Show more pages ({shown} of {total})</button>}
  </div>
}
