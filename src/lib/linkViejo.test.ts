import { describe, expect, it } from 'vitest'
import { CLAVE_QUEDARSE, esLinkViejo } from './linkViejo'

function ventana(url: string, { iframe = false, guardado = {} as Record<string, string> } = {}): Window {
  const u = new URL(url)
  const almacen = { getItem: (k: string) => guardado[k] ?? null, setItem: (k: string, v: string) => { guardado[k] = v } }
  const win: Record<string, unknown> = { location: { search: u.search, hash: u.hash, pathname: u.pathname }, localStorage: almacen }
  win.self = win
  win.top = iframe ? {} : win
  return win as unknown as Window
}

describe('link viejo del cotizador', () => {
  it('suelto en producción lleva a Poliplast App', () => {
    expect(esLinkViejo(ventana('https://poliplast-cotizador.vercel.app/'), 'production')).toBe(true)
  })
  it('dentro del CRM, en desarrollo o en pruebas no cambia', () => {
    expect(esLinkViejo(ventana('https://poliplast-cotizador.vercel.app/?embed=1', { iframe: true }), 'production')).toBe(false)
    expect(esLinkViejo(ventana('https://poliplast-cotizador.vercel.app/', { iframe: true }), 'production')).toBe(false)
    expect(esLinkViejo(ventana('http://localhost:5173/'), 'development')).toBe(false)
  })
  it('Administración: ?admin=1 se recuerda en el equipo', () => {
    const guardado: Record<string, string> = {}
    expect(esLinkViejo(ventana('https://poliplast-cotizador.vercel.app/?admin=1', { guardado }), 'production')).toBe(false)
    expect(guardado[CLAVE_QUEDARSE]).toBe('1')
    expect(esLinkViejo(ventana('https://poliplast-cotizador.vercel.app/', { guardado }), 'production')).toBe(false)
  })
  it('links de Supabase terminan de entrar', () => {
    expect(esLinkViejo(ventana('https://poliplast-cotizador.vercel.app/#access_token=x&type=recovery'), 'production')).toBe(false)
  })
})
