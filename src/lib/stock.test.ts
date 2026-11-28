import { describe, expect, it } from 'vitest'
import { stockLabel, stockMap } from './stock'

describe('stock de Contabilium en el cotizador', () => {
  it('suma por código entre empresas y arma el texto', () => {
    const { map, at } = stockMap({ companies: {
      COMARG: { at: '2026-11-28T11:30:00Z', items: { 'if-1517': { d: { vd: 2 } } } },
      FOAMFACTORY: { at: '2026-11-28T11:31:00Z', items: { 'IF-1517': { d: { vd: 1, mdq: 3 } }, X: { d: { vd: 0, mdq: 0 } } } },
    } })
    expect(at).toBe('2026-11-28T11:31:00Z')
    expect(map.get('IF-1517')).toEqual({ vd: 3, mdq: 3 })
    expect(stockLabel(map.get('IF-1517'))?.text).toBe('Stock: 3 VD · 3 MDQ')
    expect(stockLabel(map.get('X'))?.tone).toBe('none')
    expect(stockLabel(map.get('NADA'))).toBeNull()
  })
})
