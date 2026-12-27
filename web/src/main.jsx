import '@fontsource-variable/familjen-grotesk'
import '@fontsource-variable/instrument-sans'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
)

if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {})
