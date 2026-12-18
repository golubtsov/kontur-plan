import { createRoot } from 'react-dom/client'
import App from './App'
import init from './generated/kontur_core.js'
import './style.css'

const root = createRoot(document.getElementById('root')!)
init().then(() => root.render(<App />)).catch((error: unknown) => {
  console.error(error)
  root.render(<p className="loading" role="alert">Не удалось запустить планировщик.</p>)
})
