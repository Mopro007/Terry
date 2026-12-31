import '@fontsource/tinos/400.css'
import '@fontsource/tinos/700.css'
// Not used by the app. The video editor writes captions into the finished video with it.
import '@fontsource-variable/instrument-sans'
import './styles.css'
import './about.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App.jsx'
import { applyTheme } from './theme.js'

applyTheme()
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
)

if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {})
