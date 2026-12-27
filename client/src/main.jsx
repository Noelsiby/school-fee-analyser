import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { loadSchool } from './utils/school'

// The school's own details (name, logo, address…) come first, so no page ever flashes the wrong name
loadSchool().finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
