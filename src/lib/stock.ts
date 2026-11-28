// 28/11 (Felipe: «en el cotizador estaría bueno saber el stock del producto»): el stock de Contabilium por depósito
// que el CRM sincroniza 3 veces por día (crm_system_status key contabilium-stock: por empresa, items por código con
// d.vd y d.mdq). Se suma por código entre las empresas. Solo lee y solo avisa: no reserva ni cambia nada.
import { supabase } from './supabase'
import { normSku } from './rarePrice'

export type Stock = { vd: number | null; mdq: number | null }
type Company = { at?: string; items?: Record<string, { d?: { vd?: number; mdq?: number } }> }

export function stockMap(detail: { companies?: Record<string, Company> } = {}): { map: Map<string, Stock>; at: string } {
  const map = new Map<string, Stock>()
  let at = ''
  for (const company of Object.values(detail?.companies || {})) {
    if (company?.at && company.at > at) at = company.at
    for (const [code, item] of Object.entries(company?.items || {})) {
      const key = normSku(code)
      const current = map.get(key) || { vd: null, mdq: null }
      const d = item?.d || {}
      if (typeof d.vd === 'number') current.vd = (current.vd || 0) + d.vd
      if (typeof d.mdq === 'number') current.mdq = (current.mdq || 0) + d.mdq
      map.set(key, current)
    }
  }
  return { map, at }
}

export async function loadStock(): Promise<{ map: Map<string, Stock>; at: string }> {
  const { data, error } = await supabase.from('crm_system_status').select('detail').eq('key', 'contabilium-stock').maybeSingle()
  if (error || !data) return { map: new Map(), at: '' }
  return stockMap((data as { detail?: { companies?: Record<string, Company> } }).detail || {})
}

const qty = (value: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(value)

// Texto corto: «Stock: 12 VD · 3 MDQ» (o «Sin stock»). null si no hay dato de ese código.
export function stockLabel(stock?: Stock | null): { text: string; tone: 'ok' | 'none' } | null {
  if (!stock || (stock.vd == null && stock.mdq == null)) return null
  const vd = stock.vd || 0
  const mdq = stock.mdq || 0
  if (vd <= 0 && mdq <= 0) return { text: 'Sin stock', tone: 'none' }
  return { text: `Stock: ${qty(vd)} VD · ${qty(mdq)} MDQ`, tone: 'ok' }
}
