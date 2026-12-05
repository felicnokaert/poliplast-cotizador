import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './glass.css'
import './crm-theme.css'
import './polish.css'
import './dark-theme.css'
import App from './App.tsx'
import { seguirTemaDelCrm } from './lib/tema'
import { esLinkViejo } from './lib/linkViejo'
import { LinkViejo } from './components/LinkViejo'

seguirTemaDelCrm()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 5/12: el link viejo (suelto, sin ?embed=1) lleva a Poliplast App; Administración sigue con «Necesito Administración». */}
    {esLinkViejo() ? <LinkViejo /> : <App />}
  </StrictMode>,
)
