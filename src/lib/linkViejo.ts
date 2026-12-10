// Link viejo (5/12, Felipe: «desde el lunes 7/12 nadie usa los links viejos; todo adentro de Poliplast App»).
// El cotizador SUELTO (abierto directo, sin iframe ni ?embed=1) muestra «Los presupuestos ahora están en Poliplast App»
// y a los 5 s pasa solo a https://app.grupopoliplast.com.ar/ (Vender → Presupuestos).
// Excepción: la Administración (alta de productos y variantes, listas por CSV, SKU) todavía vive solo acá, así que
// Felipe y Juan tocan «Necesito Administración» y el equipo lo recuerda (localStorage). También `?admin=1` o `?vieja=1`.
// Dentro del CRM (?embed=1 en iframe) no cambia nada.

export const DESTINO_POLIPLAST_APP = 'https://app.grupopoliplast.com.ar/'
export const SEGUNDOS_REDIRECCION = 5
export const CLAVE_QUEDARSE = 'cotizador-link-viejo-quedarse'

function guardado(win: Window): Storage | null {
  try { return win.localStorage } catch { return null }
}

export function esLinkViejo(win: Window = window, modo: string = import.meta.env.MODE): boolean {
  if (modo !== 'production') return false // dev y pruebas: nunca
  try {
    if (win.self !== win.top) return false // dentro de un iframe (CRM)
  } catch {
    return false
  }
  try {
    const query = new URLSearchParams(win.location.search)
    if (query.has('embed')) return false
    if (query.get('admin') === '1' || query.get('vieja') === '1') {
      try { guardado(win)?.setItem(CLAVE_QUEDARSE, '1') } catch { /* sin almacenamiento */ }
      return false
    }
    if (/access_token=|type=recovery|error_description=/.test(win.location.hash || '')) return false
    if (guardado(win)?.getItem(CLAVE_QUEDARSE) === '1') return false
    return true
  } catch {
    return false
  }
}

/** Felipe y Juan: quedarse en el cotizador viejo para usar Administración (lo recuerda este equipo). */
export function quedarseParaAdministracion(win: Window = window): void {
  try { guardado(win)?.setItem(CLAVE_QUEDARSE, '1') } catch { /* sin almacenamiento */ }
}
