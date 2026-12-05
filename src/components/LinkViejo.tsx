import { useEffect, useState } from 'react'
import { DESTINO_POLIPLAST_APP, SEGUNDOS_REDIRECCION, quedarseParaAdministracion } from '../lib/linkViejo'
import './link-viejo.css'

/** Cartel del link viejo del cotizador: lleva a Poliplast App (sola a los 5 s). */
export function LinkViejo({ segundos = SEGUNDOS_REDIRECCION, irA = (url: string) => window.location.replace(url), recargar = () => window.location.reload() }: { segundos?: number; irA?: (url: string) => void; recargar?: () => void }) {
  const [quedan, setQuedan] = useState(segundos)
  const [frenado, setFrenado] = useState(false)

  useEffect(() => {
    if (frenado) return
    if (quedan <= 0) { irA(DESTINO_POLIPLAST_APP); return }
    const t = window.setTimeout(() => setQuedan((n) => n - 1), 1000)
    return () => window.clearTimeout(t)
  }, [quedan, frenado, irA])

  return (
    <main className="link-viejo">
      <div className="link-viejo-card">
        <img src="/poliplast-isotipo-color.png" alt="" width={56} height={56} />
        <h1>Los presupuestos ahora están en Poliplast App</h1>
        <p>Este link ya no se usa. Entrá a Poliplast App con tu cuenta y abrí <strong>Vender → Presupuestos</strong> (o «Cotizar» desde la ficha del cliente).</p>
        <a className="link-viejo-btn" href={DESTINO_POLIPLAST_APP}>Ir a Poliplast App</a>
        <p className="link-viejo-chico" aria-live="polite">
          {frenado ? 'Te quedás en esta página.' : `Te llevamos solo en ${Math.max(quedan, 0)} s.`}
          {!frenado && <> <button type="button" className="link-viejo-link" onClick={() => setFrenado(true)}>Esperar</button></>}
        </p>
        <p className="link-viejo-chico">
          <button type="button" className="link-viejo-link" onClick={() => { quedarseParaAdministracion(); recargar() }}>Necesito Administración (Felipe y Juan)</button>
        </p>
      </div>
    </main>
  )
}
