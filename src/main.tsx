import { createRoot } from 'react-dom/client'
import '@fontsource/mukta/400.css'
import '@fontsource/mukta/500.css'
import '@fontsource/mukta/600.css'
import '@fontsource/mukta/700.css'
import './styles.css'
import App from './App'
import { cleanTemp, isApp } from './native'

cleanTemp()
// In the browser, keep a copy of the app itself so it opens without internet.
if (!isApp && import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js')
createRoot(document.getElementById('root')!).render(<App />)
