import { createContext, useContext, useState } from 'react'
import { normSku, rarePriceWarning, type MlPrice } from '../lib/rarePrice'
import { stockLabel, type Stock } from '../lib/stock'
import type { ProductWithVariants, VariantWithPricing } from '../types/catalog'
import { commercialPrices } from '../lib/pricing'
import { technicalDocumentUrl } from '../lib/catalog'
import { unitsPerPack } from '../lib/packs'
import { priceForQuantity } from '../lib/quote'
import { ProductThumb } from './ProductThumb'

type OnAdd = (variant: VariantWithPricing, product: ProductWithVariants, quantity?: number) => void

// 20/11: precios de Mercado Libre por SKU y dólar del día, para avisar «⚠ Precio raro» al lado del precio.
export const MlPriceContext = createContext<{ prices: Map<string, MlPrice>; exchangeRate: number; stock?: Map<string, Stock>; stockAt?: string }>({ prices: new Map(), exchangeRate: 0 })

// 28/11: stock de Contabilium (V. Domínico y Mar del Plata) al lado del precio. Solo informa.
function StockBadge({ sku }: { sku: string }) {
  const { stock, stockAt } = useContext(MlPriceContext)
  const label = stockLabel(stock?.get(normSku(sku)))
  if (!label) return null
  const when = stockAt ? ` · Contabilium, ${new Date(stockAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''
  return <small className={`stock-badge stock-${label.tone}`} title={`Stock en Contabilium por depósito${when}`}>{label.text}</small>
}

function RarePrice({ sku, amount, currency }: { sku: string; amount?: number | null; currency?: string }) {
  const { prices, exchangeRate } = useContext(MlPriceContext)
  const text = rarePriceWarning(amount, currency || 'USD', prices.get(normSku(sku)), exchangeRate)
  if (!text) return null
  return <details className="rare-price"><summary title={text}>⚠ Precio raro</summary><p>{text}</p></details>
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(amount)
}

function formatQty(quantity: number) {
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(quantity)
}

/** Menor `min_quantity` con precio confirmado, para arrancar el selector de cantidad en el primer tramo real (ej. 0,1 en vez de 1). */
function firstTierQuantity(variant: VariantWithPricing): number {
  const tiers = variant.prices.filter((price) => price.status === 'confirmado').map((price) => price.min_quantity)
  return tiers.length > 0 ? Math.min(...tiers) : 1
}

function ResinplastRow({ product, variant, onAdd }: { product: ProductWithVariants; variant: VariantWithPricing; onAdd?: OnAdd }) {
  const prices = commercialPrices(variant)
  const [quantity, setQuantity] = useState(() => firstTierQuantity(variant))
  const tierPrice = priceForQuantity(variant, quantity, 'consumidor_final')
  const tierCount = new Set(variant.prices.filter((price) => price.status === 'confirmado' && /consumidor|minorista|maestro/i.test(price.price_list.name)).map((price) => price.min_quantity)).size
  const openDocument = async () => {
    const document = variant.technicalDocuments?.[0]; if (!document) return
    const popup = window.open('about:blank', '_blank')
    if (popup) popup.opener = null
    const url = await technicalDocumentUrl(document)
    if (url && popup) popup.location.href = url
    else popup?.close()
  }
  return (
    <div className="catalog-row resinplast-row">
      <div className="catalog-product" title={product.name}><ProductThumb photoPath={product.photo_path} name={product.name} /><span><strong>{product.name}</strong><small>{product.brand} · {product.family}{product.subfamily ? ` › ${product.subfamily}` : ''}</small>{variant.internal_note && <details className="note-toggle"><summary className="note-icon" aria-label="Ver consejo de uso">i</summary><p className="product-note">{variant.internal_note}</p></details>}{variant.hasTechnicalDoc && <button className="technical-link" onClick={openDocument}>Ficha técnica verificada</button>}</span></div>
      <span className="variant-sku">{variant.sku}</span>
      <span className="catalog-family" title={product.family}>{product.family}</span>
      <span className="catalog-subfamily" title={product.subfamily || 'Sin subfamilia'}>{product.subfamily || 'Sin subfamilia'}</span>
      <div className="catalog-price resinplast-price">
        {tierPrice ? <><strong>{formatMoney(tierPrice.amount, tierPrice.price_list.currency)}</strong><small>IVA incluido{tierCount > 1 ? ` · desde ${formatQty(tierPrice.min_quantity)}` : ''}</small><RarePrice sku={variant.sku} amount={prices.consumer?.amount} currency={prices.consumer?.price_list.currency} /><StockBadge sku={variant.sku} /></> : <em>Consultar</em>}
        <div className="quantity-stepper">
          <button type="button" aria-label="Restar" onClick={() => setQuantity((current) => Math.max(0.01, Number((current - 1).toFixed(2))))}>−</button>
          <input type="number" aria-label="Cantidad" min="0.01" step="0.01" value={quantity} onChange={(event) => setQuantity(Math.max(0.01, Number(event.target.value) || 0.01))} />
          <button type="button" aria-label="Sumar" onClick={() => setQuantity((current) => Number((current + 1).toFixed(2)))}>+</button>
        </div>
      </div>
      <span className="catalog-price">{prices.wholesale ? <><strong>{formatMoney(prices.wholesale.amount, prices.wholesale.price_list.currency)}</strong><small>IVA incluido</small></> : <em>Consultar</em>}</span>
      {onAdd ? <button className="add-button" onClick={() => onAdd(variant, product, quantity)}>Agregar</button> : <span />}
    </div>
  )
}

function CatalogRow({ product, variant, onAdd }: { product: ProductWithVariants; variant: VariantWithPricing; onAdd?: OnAdd }) {
  if (product.brand === 'Resinplast') return <ResinplastRow product={product} variant={variant} onAdd={onAdd} />
  const prices = commercialPrices(variant)
  const pack = unitsPerPack(variant)
  const priceCell = (price: typeof prices.consumer, pending: string, warn = false) => <span className="catalog-price">{price ? <><strong>{formatMoney(price.amount, price.price_list.currency)}</strong><small>IVA incluido</small>{warn && pack === 1 && <RarePrice sku={variant.sku} amount={price.amount} currency={price.price_list.currency} />}{warn && <StockBadge sku={variant.sku} />}</> : <em>{pending}</em>}</span>
  const openDocument = async () => {
    const document = variant.technicalDocuments?.[0]; if (!document) return
    const popup = window.open('about:blank', '_blank')
    if (popup) popup.opener = null
    const url = await technicalDocumentUrl(document)
    if (url && popup) popup.location.href = url
    else popup?.close()
  }
  return (
    <div className="catalog-row">
      <div className="catalog-product" title={product.name}><ProductThumb photoPath={product.photo_path} name={product.name} /><span><strong>{product.name}</strong><small>{product.brand} · {product.family}{product.subfamily ? ` › ${product.subfamily}` : ''}</small>{variant.internal_note && <details className="note-toggle"><summary className="note-icon" aria-label="Ver consejo de uso">i</summary><p className="product-note">{variant.internal_note}</p></details>}{variant.hasTechnicalDoc && <button className="technical-link" onClick={openDocument}>Ficha técnica verificada</button>}</span></div>
      <span className="variant-sku">{variant.sku}<small className="pack-size">{pack > 1 ? `Caja x ${pack} — precio total de la caja` : 'Unidad'}</small><small className={variant.approvedStock ? 'stock-verified' : 'stock-unverified'}>{variant.approvedStock ? `Stock aprobado: ${new Intl.NumberFormat('es-AR').format(variant.approvedStock.quantity)} ${variant.approvedStock.unit}` : 'Stock sin verificar'}</small></span>
      <span className="catalog-family" title={product.family}>{product.family}</span>
      <span className="catalog-subfamily" title={product.subfamily || 'Sin subfamilia'}>{product.subfamily || 'Sin subfamilia'}</span>
      {priceCell(prices.consumer, 'Precio pendiente', true)}
      {priceCell(prices.wholesale, 'Mayorista pendiente')}
      {onAdd ? <button className="add-button" onClick={() => onAdd(variant, product)}>Agregar</button> : <span />}
    </div>
  )
}

export function ProductCard({ product, onAdd }: { product: ProductWithVariants; onAdd?: OnAdd }) {
  return <>{product.variants.map((variant) => <CatalogRow key={variant.id} product={product} variant={variant} onAdd={onAdd} />)}</>
}
