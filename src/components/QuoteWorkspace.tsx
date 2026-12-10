import { useEffect, useMemo, useRef, useState } from 'react'
import { CatalogBrowser } from './CatalogBrowser'
import {
  addQuoteLine,
  automaticPricingSummary,
  groupLinesByFamily,
  groupSubtotalsByCurrency,
  lineDiscountPercent,
  lineUnitAmountAfterDiscount,
  linePricingDetails,
  quoteExpiry,
  quoteTotals,
  serializeQuoteForWhatsApp,
  whatsappUrl,
  isPriceLocked,
  withPriceLock,
  type PaymentMethod,
  type PriceMode,
  type QuoteLine,
  type QuoteMeta,
  type SavedQuote,
} from '../lib/quote'
import type { ProductWithVariants, VariantWithPricing } from '../types/catalog'
import type { CommercialRule } from '../types/commercialRules'
import { AdminPanel } from './AdminPanel'
import { fetchOfficialDollar } from '../lib/exchange'
import { useCountUp } from '../lib/useCountUp'
import { Calculator, ExternalLink, FileText, LayoutGrid, LogOut, Settings } from 'lucide-react'
import { QuoteInsights } from './QuoteInsights'
import { ProductThumb } from './ProductThumb'
import { CustomerHistoryCard } from './CustomerHistoryCard'
import { QuoteTemplates } from './QuoteTemplates'
import { Modal } from './Modal'
import { currentLines, priceChangeSummary, quotePriceChanges, type PriceChange } from '../lib/priceDrift'
import { productPhotoUrl } from '../lib/productPhotos'
import { loadTemplates, resolveTemplate, saveTemplates, templateFromLines, type QuoteTemplate } from '../lib/templates'
import { followUpDueDate, syncQuoteFollowUpInCrm } from '../lib/quoteFollowUp'
import { loadCatalog, type CatalogData } from '../lib/catalog'
import { frequentlyTogether } from '../lib/suggestions'
import { addCommercialClientPhone, loadCommercialClients, markQuotedInCrm, normalizeCompany, type CommercialClient } from '../lib/clients'
import { loadCommercialRules } from '../lib/commercialRules'
import { subirEnCrm } from '../lib/altoCrm'
import { deleteSharedQuote, loadSharedQuotes, mergeQuoteHistories, saveSharedQuote } from '../lib/sharedQuotes'
import { DEFAULT_PAYMENT_POLICIES, loadPaymentPolicies, reserveQuoteNumber, type PaymentPolicy } from '../lib/paymentPolicies'

const STORAGE_KEY = 'poliplast-cotizador-quotes-v1'
const WORKING_DRAFT_KEY = 'poliplast-cotizador-working-draft-v1'

function money(amount: number, currency: string) {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(amount)
}

/** Total que sube desde 0 al cargar; el valor final mostrado es siempre el real. */
function AnimatedMoney({ amount, currency }: { amount: number; currency: string }) {
  return <>{money(useCountUp(amount), currency)}</>
}

function loadSavedQuotes(): SavedQuote[] {
  try {
    const quotes = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as SavedQuote[]
    return quotes.map((quote) => ({ ...quote, meta: { ...quote.meta, priceMode: quote.meta.priceMode || 'automatico', outputCurrency: 'USD' } }))
  } catch { return [] }
}

function loadWorkingDraft(): SavedQuote | null {
  try {
    const draft = JSON.parse(localStorage.getItem(WORKING_DRAFT_KEY) || 'null') as SavedQuote | null
    if (!draft?.meta || !Array.isArray(draft.lines)) return null
    return { ...draft, meta: { ...draft.meta, priceMode: draft.meta.priceMode || 'automatico', outputCurrency: 'USD' } }
  } catch { return null }
}

function newMeta(_existingQuotes: SavedQuote[] = loadSavedQuotes()): QuoteMeta {
  const now = new Date()
  return {
    number: '', client: '', contact: '', phone: '', email: '', notes: '',
    paymentMethod: 'transferencia', paymentTermDays: 0, priceMode: 'automatico', validDays: 7, discountPercent: 0, surchargePercent: 0,
    exchangeRate: 0, outputCurrency: 'USD', status: 'borrador', createdAt: now.toISOString(),
  }
}

function formatQuantity(quantity: number) { return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(quantity) }

function BrandMark({ brand }: { brand: string }) {
  if (brand === 'Grupo Poliplast') return <img className="brand-logo" src="/poliplast-isotipo-color.png" alt="Grupo Poliplast" />
  return <div className={`brand-mark brand-mark-${brand.toLowerCase().replace(/\W/g, '')}`}><span>línea</span><strong>{brand}</strong></div>
}

function QuotePreview({ quote, rules, photos, onClose }: { quote: SavedQuote; rules: CommercialRule[]; photos: Map<string, string | null>; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const totals = quoteTotals(quote.lines, quote.meta.discountPercent, quote.meta.surchargePercent, quote.meta.exchangeRate, quote.meta.outputCurrency, quote.meta.priceMode, rules)
  const brands = [...new Set(quote.lines.map((line) => line.brand))]
  const principalBrand = brands.length === 1 ? brands[0] : 'Grupo Poliplast'
  const conversion = quote.meta.outputCurrency === 'ARS' ? quote.meta.exchangeRate : 1
  const expires = quoteExpiry(quote.meta.createdAt, quote.meta.validDays)

  return (
    <Modal label="Vista previa del mensaje de cotización" onClose={onClose}>
      <section className={`quote-preview preview-${principalBrand.toLowerCase().replace(/\W/g, '')}`}>
        <div className="preview-actions no-print">
          <button onClick={onClose}>Volver</button>
          <button onClick={() => window.print()}>Imprimir / guardar PDF</button>
          <button className="primary-action inline" onClick={async () => { await navigator.clipboard.writeText(serializeQuoteForWhatsApp(quote, rules)); setCopied(true); window.setTimeout(() => setCopied(false), 1800) }}>{copied ? 'Copiado ✓' : 'Copiar mensaje'}</button>
        </div>
        <header className="preview-header">
          <div className="preview-brands"><BrandMark brand={principalBrand} />{principalBrand !== 'Grupo Poliplast' && <BrandMark brand="Grupo Poliplast" />}</div>
          <div className="preview-number"><span>Cotización</span><strong>{quote.meta.number || 'Se asigna al guardar'}</strong><small>{new Date(quote.meta.createdAt).toLocaleDateString('es-AR')}</small></div>
        </header>
        <div className="preview-client">
          <div><span>Cliente</span><strong>{quote.meta.client || 'Consumidor final'}</strong></div>
          {quote.meta.contact && <div><span>Contacto</span><strong>{quote.meta.contact}</strong></div>}
          {quote.meta.phone && <div><span>WhatsApp</span><strong>{quote.meta.phone}</strong></div>}
          {quote.meta.email && <div><span>Email</span><strong>{quote.meta.email}</strong></div>}
        </div>
        <table className="preview-table">
          <thead><tr><th>Producto</th><th>SKU</th><th>Cantidad</th><th>Unitario</th><th>Total</th></tr></thead>
          {groupLinesByFamily(quote.lines).map((group) => {
            const groupTotal = group.lines.reduce((sum, line) => {
              const price = linePricingDetails(line, quote.meta.priceMode, rules, quote.lines, quote.meta.exchangeRate).price
              return sum + (price ? lineUnitAmountAfterDiscount(price, line)! * line.quantity * conversion : 0)
            }, 0)
            return (
            <tbody key={group.family} className="preview-table-group">
              <tr className="preview-table-group-header"><td colSpan={5}>{group.family}</td></tr>
              {group.lines.map((line) => {
                const details = linePricingDetails(line, quote.meta.priceMode, rules, quote.lines, quote.meta.exchangeRate)
                const price = details.price
                const discountPercent = lineDiscountPercent(line)
                const discountedUnit = lineUnitAmountAfterDiscount(price, line)
                return <tr key={line.id}><td><div className="preview-product">{productPhotoUrl(line.photoPath ?? photos.get(line.productId)) && <img className="preview-photo" src={productPhotoUrl(line.photoPath ?? photos.get(line.productId))!} alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} />}<div><strong>{line.productName}</strong>{details.outcome.startsWith('Regla aplicada') && <><small>{details.priceLabel}</small><small className="rule-note">{details.condition} {details.outcome}</small></>}</div></div></td><td>{line.variant.sku}</td><td>{formatQuantity(line.quantity)}{details.physicalUnits !== line.quantity && <small>{formatQuantity(details.physicalUnits)} u. físicas</small>}</td><td>{price ? money(discountedUnit! * conversion, quote.meta.outputCurrency) : 'A confirmar'}{price && discountPercent > 0 && <small>Desc. {discountPercent}% (antes {money(price.amount * conversion, quote.meta.outputCurrency)})</small>}{price && <small>Neto {money((details.netUnitAmount ?? 0) * details.unitsPerPack * conversion, quote.meta.outputCurrency)} + IVA {(price.vatRate * 100).toFixed(0)}%</small>}</td><td>{price ? money(discountedUnit! * line.quantity * conversion, quote.meta.outputCurrency) : 'A confirmar'}</td></tr>
              })}
              {group.lines.length > 1 && <tr className="preview-table-group-subtotal"><td colSpan={4}>Subtotal {group.family}</td><td>{money(groupTotal, quote.meta.outputCurrency)}</td></tr>}
            </tbody>
            )
          })}
        </table>
        <div className="preview-summary">
          <div><span>Subtotal</span><strong>{money(totals.subtotal * conversion, quote.meta.outputCurrency)}</strong></div>
          {totals.discount > 0 && <div><span>Descuento ({quote.meta.discountPercent}%)</span><strong>− {money(totals.discount * conversion, quote.meta.outputCurrency)}</strong></div>}
          {totals.surcharge > 0 && <div><span>Financiación/recargo ({quote.meta.surchargePercent}%)</span><strong>{money(totals.surcharge * conversion, quote.meta.outputCurrency)}</strong></div>}
          <div><span>IVA incluido</span><strong>{money(totals.vat * conversion, quote.meta.outputCurrency)}</strong></div>
          <div className="preview-grand"><span>Total</span><strong>{money(totals.convertedTotal, quote.meta.outputCurrency)}</strong></div>
          {totals.currencies.size === 1 && totals.currencies.has('USD') && quote.meta.exchangeRate > 0 && <div><span>Equivalente estimado en pesos</span><strong>{money(totals.total * quote.meta.exchangeRate, 'ARS')}</strong></div>}
        </div>
        <footer className="preview-footer">
          <p><strong>Condición:</strong> {quote.meta.paymentMethod.replace('_', ' ')}{quote.meta.paymentMethod === 'cheque' ? ` a ${quote.meta.paymentTermDays ?? 0} días` : ''} · <strong>Validez:</strong> hasta {expires.toLocaleDateString('es-AR')}</p>
          <p>Todos los precios indicados incluyen IVA.</p>
          {quote.meta.outputCurrency === 'USD' && <p>Esta cotización está expresada en dólares estadounidenses. Si se cancela en pesos argentinos, el importe se calculará al tipo de cambio vendedor para dólar billete del Banco de la Nación Argentina correspondiente al día hábil anterior a la acreditación efectiva del pago.</p>}
          {quote.meta.outputCurrency === 'ARS' && <p>Equivalencia calculada a un tipo de cambio de {money(quote.meta.exchangeRate, 'ARS')} por USD. El importe definitivo en pesos se determinará al tipo de cambio vendedor para dólar billete del Banco de la Nación Argentina correspondiente al día hábil anterior a la acreditación efectiva del pago.</p>}
          {quote.meta.notes && <p><strong>Observaciones:</strong> {quote.meta.notes}</p>}
          <p className="preview-legal">Documento comercial no fiscal · Precios y disponibilidad sujetos a confirmación · Grupo Poliplast</p>
        </footer>
      </section>
    </Modal>
  )
}

export function QuoteWorkspace({ userEmail, userId, onSignOut }: { userEmail: string; userId: string; onSignOut?: () => void }) {
  const [initialDraft] = useState(loadWorkingDraft)
  const [lines, setLines] = useState<QuoteLine[]>(() => initialDraft?.lines ?? [])
  const [meta, setMeta] = useState<QuoteMeta>(() => initialDraft?.meta ?? newMeta())
  const [savedQuotes, setSavedQuotes] = useState<SavedQuote[]>(loadSavedQuotes)
  const [activeSection, setActiveSection] = useState<'catalogo' | 'cotizacion' | 'historial' | 'administracion'>('historial')
  // Adentro del CRM con alto automático: al cambiar de sección, la página del CRM vuelve al principio del cotizador.
  const primeraSeccion = useRef(true)
  useEffect(() => { if (primeraSeccion.current) { primeraSeccion.current = false; return } subirEnCrm() }, [activeSection])
  const [productPickerOpen, setProductPickerOpen] = useState(false)
  const [lastAdded, setLastAdded] = useState('')
  const [busyQuoteDelete, setBusyQuoteDelete] = useState('')
  const [deleteConfirmQuote, setDeleteConfirmQuote] = useState<SavedQuote | null>(null)
  const [historyStatus, setHistoryStatus] = useState<'todas' | QuoteMeta['status']>('todas')
  const [historySearch, setHistorySearch] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [clientOpen, setClientOpen] = useState(true)
  const [whatsappOpen, setWhatsappOpen] = useState(false)
  const [whatsappPhone, setWhatsappPhone] = useState('')
  const [newWhatsappPhone, setNewWhatsappPhone] = useState('')
  const [exchangeInfo, setExchangeInfo] = useState({ source: 'Dólar oficial (venta)', fetchedAt: '', loading: true, error: '' })
  const [exchangeMode, setExchangeMode] = useState<'automatico' | 'manual'>('automatico')
  const [clients, setClients] = useState<CommercialClient[]>([])
  const [crmNotice, setCrmNotice] = useState('')
  const findCrmClient = (name: string) => { const key = normalizeCompany(name); return key ? clients.find((item) => normalizeCompany(item.company) === key) : undefined }
  const [rules, setRules] = useState<CommercialRule[]>([])
  const [rulesStatus, setRulesStatus] = useState<'cargando' | 'ok' | 'error'>('cargando')
  const [quoteSyncStatus, setQuoteSyncStatus] = useState<'cargando' | 'compartido' | 'local' | 'guardando'>('cargando')
  const [paymentPolicies, setPaymentPolicies] = useState<PaymentPolicy[]>(DEFAULT_PAYMENT_POLICIES)
  const [catalogForSuggestions, setCatalogForSuggestions] = useState<CatalogData | null>(null)
  const [templates, setTemplates] = useState<QuoteTemplate[]>(() => loadTemplates())
  const hasOpenQuotes = savedQuotes.some((quote) => quote.meta.status === 'borrador' || quote.meta.status === 'enviada')
  const needsCatalog = (lines.length > 0 && savedQuotes.length > 1) || templates.length > 0 || hasOpenQuotes || (meta.client.trim().length >= 4 && savedQuotes.length > 0)
  useEffect(() => {
    if (!needsCatalog || catalogForSuggestions) return
    let cancelled = false
    loadCatalog().then((result) => { if (!cancelled) setCatalogForSuggestions(result) }).catch(() => { /* sin catálogo no hay sugerencias, nada más */ })
    return () => { cancelled = true }
  }, [needsCatalog, catalogForSuggestions])
  const togetherSuggestions = useMemo(() => {
    if (!catalogForSuggestions) return []
    const products = new Map(catalogForSuggestions.products.map((product) => [product.id, product]))
    return frequentlyTogether(savedQuotes, lines, { excludeNumber: meta.number, limit: 6 }).flatMap((suggestion) => {
      const product = products.get(suggestion.productId)
      const variant = product?.variants.find((item) => item.id === suggestion.variantId) ?? product?.variants[0]
      return product && variant ? [{ ...suggestion, product, variant }] : []
    }).slice(0, 4)
  }, [catalogForSuggestions, savedQuotes, lines, meta.number])
  const photoByProduct = useMemo(() => new Map((catalogForSuggestions?.products ?? []).map((product) => [product.id, product.photo_path ?? null])), [catalogForSuggestions])
  // Alertas de precio: contra el catálogo de hoy, solo para lo que todavía se puede mandar (borrador o enviada).
  const priceChangesByQuote = useMemo(() => {
    const result = new Map<string, PriceChange[]>()
    if (!catalogForSuggestions) return result
    for (const quote of savedQuotes) {
      if ((quote.meta.status !== 'borrador' && quote.meta.status !== 'enviada') || isPriceLocked(quote.meta)) continue
      const changes = quotePriceChanges(quote, catalogForSuggestions.products, rules)
      if (changes.length) result.set(quote.meta.number, changes)
    }
    return result
  }, [catalogForSuggestions, savedQuotes, rules])
  const activePriceChanges = useMemo(() => (catalogForSuggestions && lines.length > 0 && !isPriceLocked(meta) ? quotePriceChanges({ meta, lines, updatedAt: '' }, catalogForSuggestions.products, rules) : []), [catalogForSuggestions, lines, meta, rules])
  const totals = useMemo(() => quoteTotals(lines, meta.discountPercent, meta.surchargePercent, meta.exchangeRate, meta.outputCurrency, meta.priceMode, rules), [lines, meta, rules])
  const sourceCurrency = totals.currencies.size === 1 ? [...totals.currencies][0] : 'USD'
  const stockWarnings = lines.filter((line) => line.variant.approvedStock && line.quantity > line.variant.approvedStock.quantity)
  const canAdjustCommercialTerms = ['felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar', 'diego@grupopoliplast.com.ar'].includes(userEmail.toLowerCase())
  const canAccessAdministration = ['felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar', 'diego@grupopoliplast.com.ar', 'cowork@grupopoliplast.com.ar'].includes(userEmail.toLowerCase())
  const visibleQuotes = useMemo(() => {
    const needle = historySearch.trim().toLocaleLowerCase('es-AR')
    return savedQuotes
      .filter((quote) => historyStatus === 'todas' || quote.meta.status === historyStatus)
      .filter((quote) => !needle || [quote.meta.number, quote.meta.client, quote.meta.contact, quote.meta.email, ...quote.lines.flatMap((line) => [line.productName, line.variant.sku])].some((value) => String(value).toLocaleLowerCase('es-AR').includes(needle)))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }, [savedQuotes, historyStatus, historySearch])
  const editingSavedQuote = savedQuotes.some((quote) => quote.meta.number === meta.number)

  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(savedQuotes)) } catch { /* sin espacio o bloqueado: sigue funcionando sin copia local */ } }, [savedQuotes])
  // El número se reserva recién al guardar (ver `save`), no al abrir el borrador,
  // para no dejar huecos en la numeración con cotizaciones abiertas y descartadas.

  const refreshAutomaticExchange = () => {
    setExchangeMode('automatico')
    setExchangeInfo((current) => ({ ...current, loading: true, error: '' }))
    fetchOfficialDollar().then((result) => {
      setMeta((current) => ({ ...current, exchangeRate: result.rate }))
      setExchangeInfo({ source: result.source, fetchedAt: result.fetchedAt, loading: false, error: '' })
    }).catch(() => setExchangeInfo({ source: 'Manual', fetchedAt: '', loading: false, error: 'No se pudo actualizar automáticamente' }))
  }
  useEffect(() => {
    loadSharedQuotes()
      .then((remote) => { setSavedQuotes((local) => mergeQuoteHistories(local, remote)); setQuoteSyncStatus('compartido') })
      .catch(() => setQuoteSyncStatus('local'))
  }, [])
  useEffect(() => {
    const updatedAt = new Date().toISOString()
    try { localStorage.setItem(WORKING_DRAFT_KEY, JSON.stringify({ meta, lines, updatedAt })) } catch { /* ídem */ }
  }, [meta, lines])
  useEffect(() => { loadCommercialClients(userId).then(setClients).catch(() => setClients([])) }, [userId])
  // Desde el CRM ("Cotizar" en la ficha del cliente) se llega con ?cliente=Empresa: arranca una
  // cotización nueva con esa empresa elegida. Se lee una sola vez y se saca de la dirección.
  // Acepta ?cliente= (o ?empresa=, como mandaba el CRM antes) y ?telefono=.
  const [{ crmClientParam, crmPhoneParam }] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    return { crmClientParam: (params.get('cliente') ?? params.get('empresa') ?? '').trim(), crmPhoneParam: (params.get('telefono') ?? '').trim() }
  })
  useEffect(() => {
    if (!crmClientParam) return
    setActiveSection('cotizacion'); setClientOpen(true)
    // Si había otra empresa en el borrador, sus datos de contacto no se arrastran a esta.
    setMeta((current) => current.client === crmClientParam ? current : { ...current, client: crmClientParam, contact: '', phone: crmPhoneParam, email: '' })
    window.history.replaceState(null, '', window.location.pathname)
  }, [crmClientParam, crmPhoneParam])
  useEffect(() => {
    if (!crmClientParam || !clients.length) return
    const client = findCrmClient(crmClientParam)
    if (client) setMeta((current) => current.client === crmClientParam ? { ...current, contact: current.contact || client.contact, phone: current.phone || client.phone, email: current.email || client.email } : current)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crmClientParam, clients])
  useEffect(() => { loadPaymentPolicies().then(setPaymentPolicies) }, [])
  useEffect(() => {
    // Se carga una sola vez por sesión (no depende de líneas/cantidad/fecha):
    // la resolución en sí se recalcula sola porque `totals` y cada llamado a
    // resolvedLinePrice reevalúan contra `rules` en cada render.
    loadCommercialRules()
      .then((result) => { setRules(result); setRulesStatus('ok') })
      .catch(() => { setRules([]); setRulesStatus('error') })
  }, [])
  useEffect(() => {
    fetchOfficialDollar().then((result) => {
      setMeta((current) => ({ ...current, exchangeRate: result.rate }))
      setExchangeInfo({ source: result.source, fetchedAt: result.fetchedAt, loading: false, error: '' })
    }).catch(() => setExchangeInfo({ source: 'Manual', fetchedAt: '', loading: false, error: 'No se pudo actualizar automáticamente' }))
  }, [])

  const add = (variant: VariantWithPricing, product: ProductWithVariants, quantity = 1) => {
    setLines((current) => addQuoteLine(current, variant, product, quantity))
    setLastAdded(`${product.name} agregado a la cotización`)
    window.setTimeout(() => setLastAdded(''), 2200)
  }
  const refreshPrices = () => {
    if (!catalogForSuggestions) return
    if (isPriceLocked(meta) && !window.confirm('Esta cotización ya se envió con estos precios. Si los actualizás, ya no coincide con lo que vio el cliente. ¿Actualizar igual?')) return
    setLines((current) => currentLines(current, catalogForSuggestions.products))
    setLastAdded('Precios actualizados con el catálogo de hoy')
    window.setTimeout(() => setLastAdded(''), 2400)
  }
  const repeatQuote = (quote: SavedQuote) => {
    if (!catalogForSuggestions) return
    const { items, missing } = resolveTemplate(templateFromLines(`Cotización ${quote.meta.number}`, quote.lines, quote.meta.number), catalogForSuggestions.products)
    setLines((current) => items.reduce((acc, item) => addQuoteLine(acc, item.variant, item.product, item.quantity), current))
    setLastAdded(missing.length ? `Cotización ${quote.meta.number}: se cargaron ${items.length}; ${missing.length} ya no están en el catálogo (${missing.map((item) => item.sku).join(', ')})` : `Se cargó la cotización ${quote.meta.number} con los precios de hoy`)
    window.setTimeout(() => setLastAdded(''), 3600)
  }
  const saveTemplate = (name: string) => {
    const next = [templateFromLines(name, lines, crypto.randomUUID()), ...templates]
    setTemplates(next); saveTemplates(next)
    setLastAdded(`Plantilla "${name.trim()}" guardada en este equipo`)
    window.setTimeout(() => setLastAdded(''), 2400)
  }
  const deleteTemplate = (template: QuoteTemplate) => {
    if (!window.confirm(`¿Borrar la plantilla "${template.name}"?`)) return
    const next = templates.filter((item) => item.id !== template.id)
    setTemplates(next); saveTemplates(next)
  }
  const useTemplate = (template: QuoteTemplate) => {
    if (!catalogForSuggestions) return
    const { items, missing } = resolveTemplate(template, catalogForSuggestions.products)
    setLines((current) => items.reduce((acc, item) => addQuoteLine(acc, item.variant, item.product, item.quantity), current))
    setLastAdded(missing.length ? `Plantilla "${template.name}": se agregaron ${items.length}; ${missing.length} ya no están en el catálogo (${missing.map((item) => item.sku).join(', ')})` : `Plantilla "${template.name}" agregada con los precios de hoy`)
    window.setTimeout(() => setLastAdded(''), 3600)
  }
  const updateMeta = <K extends keyof QuoteMeta>(field: K, value: QuoteMeta[K]) => setMeta((current) => ({ ...current, [field]: value }))
  const snapshot = (): SavedQuote => ({ meta, lines, updatedAt: new Date().toISOString() })
  // El número se reserva recién acá, la primera vez que la cotización se guarda de verdad
  // (guardar, guardar-y-crear-otra o enviar por WhatsApp), no al abrir el borrador.
  const savingRef = useRef<Promise<SavedQuote> | null>(null)
  // Guarda una cotización ya armada (historial local, "Coticé hoy", seguimiento en el CRM y base compartida).
  const persistQuote = async (incoming: SavedQuote): Promise<SavedQuote> => {
      const quote: SavedQuote = { ...incoming, meta: withPriceLock(incoming.meta) }
      if (quote.meta.priceLockedAt !== meta.priceLockedAt) setMeta((current) => ({ ...current, priceLockedAt: quote.meta.priceLockedAt }))
      setSavedQuotes((current) => mergeQuoteHistories(current.filter((item) => item.meta.number !== quote.meta.number), [quote]))
      setQuoteSyncStatus('guardando')
      // "Coticé hoy" en la ficha del CRM, solo si la empresa ya está en el CRM (si no, está el botón
      // "Agregar al CRM" en los datos del cliente). Nunca se registra como venta.
      const crmClient = findCrmClient(quote.meta.client)
      if (crmClient) markQuotedInCrm(userId, userEmail, crmClient).then(() => setCrmNotice(`Marcado en el CRM: coticé hoy a ${crmClient.company}.`)).catch((error) => setCrmNotice(error instanceof Error ? error.message : 'No se pudo marcar en el CRM.'))
      // Enviada → tarea de seguimiento en el CRM (a 2 días hábiles); aceptada o rechazada → se cierra. Nunca bloquea el guardado.
      syncQuoteFollowUpInCrm(userId, userEmail, quote, crmClient?.id ?? '').then((change) => {
        if (change === 'creada') setCrmNotice(`Se creó la tarea de seguimiento en el CRM para el ${followUpDueDate().split('-').reverse().join('/')}.`)
        else if (change === 'cerrada') setCrmNotice('Se marcó como hecho el seguimiento de esta cotización en el CRM.')
        else if (change === 'sin_espacio') setCrmNotice('No se creó el seguimiento: abrí el CRM una vez con tu cuenta para poder crear tareas desde acá.')
      }).catch(() => setCrmNotice('No se pudo crear o actualizar el seguimiento en el CRM. La cotización quedó guardada; volvé a guardarla o creá la tarea a mano.'))
      try { await saveSharedQuote(quote, userId, rules); setQuoteSyncStatus('compartido'); setLastAdded(`Cotización ${quote.meta.number} guardada`) } catch { setQuoteSyncStatus('local'); setLastAdded(`Cotización ${quote.meta.number} guardada en este equipo; falta sincronizar`) }
      window.setTimeout(() => setLastAdded(''), 2400)
      return quote
  }
  // Si ya hay un guardado en curso se espera a que termine; si ese pedido traía cambios de estado (ej. pasar a Enviada), se
  // guardan encima del resultado del primero (sin reservar otro número) en vez de perderse.
  const save = (overrides: Partial<QuoteMeta> = {}): Promise<SavedQuote> => {
    const hasOverrides = Object.keys(overrides).length > 0
    if (hasOverrides) setMeta((current) => ({ ...current, ...overrides }))
    let promise: Promise<SavedQuote>
    const track = (work: Promise<SavedQuote>) => {
      promise = work.finally(() => { if (savingRef.current === promise) savingRef.current = null })
      savingRef.current = promise
      return promise
    }
    if (savingRef.current) return hasOverrides ? track(savingRef.current.then((first) => persistQuote({ ...first, meta: { ...first.meta, ...overrides } }))) : savingRef.current
    return track((async () => {
      const number = meta.number || await reserveQuoteNumber(savedQuotes.map((quote) => quote.meta.number))
      if (!meta.number) setMeta((current) => ({ ...current, number }))
      return persistQuote({ ...snapshot(), meta: { ...meta, number, ...overrides } })
    })())
  }
  const startNew = () => {
    const draft = newMeta(savedQuotes)
    setMeta(draft); setLines([]); setProductPickerOpen(true); setActiveSection('cotizacion')
  }
  const closeWithoutSaving = () => {
    if (lines.length > 0 && !window.confirm('¿Cerrar esta cotización sin guardar los cambios?')) return
    startNew()
    setActiveSection('historial')
  }
  const saveAndStartNew = async () => { await save(); startNew() }
  const loadQuote = (quote: SavedQuote) => { setMeta({ ...quote.meta, outputCurrency: 'USD' }); setLines(quote.lines); setProductPickerOpen(false); setActiveSection('cotizacion') }
  const confirmDeleteQuote = async () => {
    const quote = deleteConfirmQuote
    if (!quote) return
    setDeleteConfirmQuote(null)
    setBusyQuoteDelete(quote.meta.number)
    try {
      await deleteSharedQuote(quote.meta.number)
      setSavedQuotes((current) => current.filter((item) => item.meta.number !== quote.meta.number))
      setLastAdded(`Cotización ${quote.meta.number} eliminada.`)
    } catch (error) {
      setLastAdded(error instanceof Error ? error.message : `No se pudo eliminar ${quote.meta.number}.`)
    } finally {
      setBusyQuoteDelete('')
      window.setTimeout(() => setLastAdded(''), 2400)
    }
  }
  const sendWhatsApp = async (phone = whatsappPhone) => {
    // La pestaña se abre ya, dentro del toque del usuario (los navegadores bloquean ventanas abiertas después de esperar
    // al servidor), y se completa cuando termina el guardado.
    const popup = window.open('about:blank', '_blank')
    if (popup) popup.opener = null
    try {
      // Mandarla por WhatsApp la deja como "Enviada" (y dispara el seguimiento en el CRM); si ya tenía otro estado, se respeta.
      const quote = await save(meta.status === 'borrador' ? { status: 'enviada' } : {})
      const message = serializeQuoteForWhatsApp(quote, rules, paymentPolicies.find((item) => item.id === meta.paymentMethod))
      const url = whatsappUrl(phone, message)
      if (popup) popup.location.href = url
      else window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      popup?.close()
      throw error
    }
    setWhatsappOpen(false)
  }
  const matchingClient = findCrmClient(meta.client)
  const addToCrm = async () => {
    const company = meta.client.trim()
    if (!company) return
    try {
      await markQuotedInCrm(userId, userEmail, { company, contact: meta.contact, phone: meta.phone, email: meta.email })
      setClients((current) => [...current, { id: company, company, legalName: '', cuit: '', contact: meta.contact, phone: meta.phone, phones: meta.phone ? [meta.phone] : [], email: meta.email, origin: 'mio' }])
      setCrmNotice(`${company} se agregó a tus empresas del CRM, marcada como cotizada hoy.`)
    } catch (error) {
      setCrmNotice(error instanceof Error ? error.message : 'No se pudo agregar al CRM.')
    }
  }
  const availablePhones = [...new Set([...(matchingClient?.phones ?? []), meta.phone].filter(Boolean))]
  const openWhatsApp = () => { setWhatsappPhone(availablePhones[0] ?? ''); setNewWhatsappPhone(''); setWhatsappOpen(true) }
  const saveNewPhone = async () => {
    if (!matchingClient) return
    try {
      await addCommercialClientPhone(matchingClient.id, newWhatsappPhone, userId)
      const normalized = newWhatsappPhone.replace(/\D/g, '')
      setClients((current) => current.map((client) => client.id === matchingClient.id ? { ...client, phones: [...new Set([...client.phones, normalized])], phone: client.phone || normalized } : client))
      setWhatsappPhone(normalized); setNewWhatsappPhone(''); setLastAdded('Número agregado a la ficha compartida del cliente')
      window.setTimeout(() => setLastAdded(''), 2200)
    } catch {
      setLastAdded('No se pudo guardar el número. Revisá la conexión e intentá otra vez.')
      window.setTimeout(() => setLastAdded(''), 3000)
    }
  }
  const canPreview = lines.length > 0 && totals.pendingLines === 0 && totals.currencies.size <= 1 && (meta.outputCurrency === 'USD' || meta.exchangeRate > 0)
  // Al escribir o elegir de la lista: si coincide con una empresa del CRM, completa contacto,
  // WhatsApp y email (solo los que están vacíos, para no pisar lo que ya se cargó a mano).
  const pickClient = (value: string) => {
    setCrmNotice('')
    const client = findCrmClient(value)
    setMeta((current) => client
      ? { ...current, client: value, contact: current.contact || client.contact, phone: current.phone || client.phone, email: current.email || client.email }
      : { ...current, client: value })
  }
  const selectPaymentPolicy = (id: string) => {
    const policy = paymentPolicies.find((item) => item.id === id)
    setMeta((current) => ({ ...current, paymentMethod: id, discountPercent: policy?.discountPercent ?? current.discountPercent, surchargePercent: policy?.surchargePercent ?? current.surchargePercent }))
  }

  return (
    <div className="crm-layout">
      {/* Menú lateral oscuro, igual al del CRM (misma estructura y estilo; ver crm-theme.css). */}
      <aside className="crm-sidebar" aria-label="Navegación principal">
        <div className="crm-brand"><img className="crm-brand-logo" src="/poliplast-logo.png" alt="Grupo Poliplast" /></div>
        <nav className="crm-nav">
          <span className="crm-nav-title">Cotizador</span>
          <button aria-current={activeSection === 'historial' ? 'page' : undefined} className={activeSection === 'historial' ? 'active' : ''} onClick={() => setActiveSection('historial')}><FileText size={18} /> Cotizaciones <span className="crm-nav-badge">{savedQuotes.length}</span></button>
          <button aria-current={activeSection === 'cotizacion' ? 'page' : undefined} className={activeSection === 'cotizacion' ? 'active' : ''} onClick={() => setActiveSection('cotizacion')}><Calculator size={18} /> Cotización activa{lines.length > 0 && <span className="crm-nav-badge">{lines.length}</span>}</button>
          <button aria-current={activeSection === 'catalogo' ? 'page' : undefined} className={activeSection === 'catalogo' ? 'active' : ''} onClick={() => setActiveSection('catalogo')}><LayoutGrid size={18} /> Catálogo</button>
          {canAccessAdministration && <button aria-current={activeSection === 'administracion' ? 'page' : undefined} className={activeSection === 'administracion' ? 'active' : ''} onClick={() => setActiveSection('administracion')}><Settings size={18} /> Administración</button>}
          <span className="crm-nav-title">Poliplast</span>
          <a className="crm-nav-link" href="https://app.grupopoliplast.com.ar/" target="_blank" rel="noreferrer"><ExternalLink size={18} /> Abrir el CRM</a>
        </nav>
        <div className="crm-sidebar-note">
          <span className="crm-eyebrow">Sesión</span>
          <p title={userEmail}>{userEmail}</p>
          {onSignOut && <button className="crm-link-button" onClick={onSignOut}><LogOut size={13} /> Salir</button>}
        </div>
      </aside>

      {activeSection === 'administracion' ? <AdminPanel userEmail={userEmail} /> : activeSection === 'historial' ? (
        <main className="history-page">
          <div className="page-intro page-intro-actions"><div><span className="eyebrow">Seguimiento comercial</span><h1>Cotizaciones</h1><p className="muted">{quoteSyncStatus === 'compartido' ? 'Historial sincronizado en todas tus computadoras.' : quoteSyncStatus === 'guardando' ? 'Sincronizando…' : quoteSyncStatus === 'cargando' ? 'Buscando cotizaciones…' : 'Modo local: la sincronización todavía no está disponible.'}</p></div><div className="history-actions">{lines.length > 0 && <button className="secondary-action" onClick={() => setActiveSection('cotizacion')}>Continuar borrador {meta.number}</button>}<button className="primary-action inline" onClick={startNew}>+ Nueva cotización</button></div></div>
          {savedQuotes.length > 0 && <QuoteInsights quotes={savedQuotes} rules={rules} onOpen={loadQuote} />}
          {savedQuotes.length > 0 && <div className="history-toolbar"><input type="search" aria-label="Buscar cotizaciones" placeholder="Buscar número, cliente, contacto, producto o SKU" value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} /><div className="history-filters" aria-label="Filtrar cotizaciones">{(['todas', 'borrador', 'enviada', 'aceptada', 'rechazada'] as const).map((status) => <button key={status} className={historyStatus === status ? 'active' : ''} onClick={() => setHistoryStatus(status)}>{status} <span>{status === 'todas' ? savedQuotes.length : savedQuotes.filter((quote) => quote.meta.status === status).length}</span></button>)}</div></div>}
          {savedQuotes.length === 0 ? <div className="empty-state">Todavía no hay cotizaciones guardadas. Tocá <strong>+ Nueva cotización</strong> para armar la primera.</div> : visibleQuotes.length === 0 ? <div className="empty-state">No hay cotizaciones que coincidan con la búsqueda y el estado.</div> : <div className="history-list">{visibleQuotes.map((quote) => <article key={quote.meta.number}><div><strong>{quote.meta.client || 'Sin cliente'}</strong><span>{quote.meta.number} · {quote.lines.length} renglones · {new Date(quote.updatedAt).toLocaleString('es-AR')}</span>{isPriceLocked(quote.meta) && <em className="muted small" title="Son los precios que vio el cliente al recibirla">🔒 Precios congelados desde el {new Date(quote.meta.priceLockedAt!).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}</em>}{priceChangesByQuote.has(quote.meta.number) && <em className="price-alert" title="Abrí la cotización para ver los renglones y actualizar los precios">⚠ Precios cambiaron: {priceChangeSummary(priceChangesByQuote.get(quote.meta.number)!)}</em>}</div><span className={`status status-${quote.meta.status}`}>{quote.meta.status}</span><button onClick={() => loadQuote(quote)}>Continuar</button><button className="quote-cancel-x" title="Eliminar definitivamente" aria-label={`Eliminar cotización ${quote.meta.number} para siempre`} disabled={busyQuoteDelete === quote.meta.number} onClick={() => setDeleteConfirmQuote(quote)}>✕</button></article>)}</div>}
      {deleteConfirmQuote && <Modal label="Confirmar eliminación" onClose={() => setDeleteConfirmQuote(null)}><section className="admin-confirm"><h2>Eliminar cotización</h2><p className="muted">¿Confirmás que querés eliminar la cotización Nº {deleteConfirmQuote.meta.number} ({deleteConfirmQuote.meta.client || 'sin cliente'})? No se puede deshacer.</p><div className="admin-actions"><button onClick={() => setDeleteConfirmQuote(null)}>No</button><button className="danger-outline" onClick={confirmDeleteQuote}>Sí, eliminar</button></div></section></Modal>}
        </main>
      ) : activeSection === 'catalogo' ? (
        <main className="catalog-page">
          <div className="page-intro page-intro-actions"><div><span className="eyebrow">Catálogo comercial</span><h1>Productos</h1><p className="muted">Buscá por nombre, SKU, familia o subfamilia y agregá cada producto a la cotización activa.</p></div><button className="primary-action inline" onClick={() => setActiveSection('cotizacion')}>Ver cotización ({lines.length})</button></div>
          <CatalogBrowser title="Catálogo Grupo Poliplast" onAdd={add} exchangeRate={meta.exchangeRate} allowPriceListPrint />
        </main>
      ) : (
        <main className="quote-page">
          <section className="quote-builder">
            <div className="quote-heading"><div><span className="eyebrow">Herramienta interna</span><h1>{editingSavedQuote ? `Editando cotización ${meta.number}` : 'Nueva cotización'}</h1><p className="muted">{editingSavedQuote ? 'Los cambios conservarán el mismo número y quedarán disponibles para todo el equipo.' : 'Cotizá con el catálogo vigente y conservá el control antes de enviar.'}</p></div><div className="quote-status">{meta.number || 'Se asigna al guardar'}</div></div>
            <div className={`client-card ${clientOpen ? 'open' : 'collapsed'}`}>
              <button className="client-toggle" onClick={() => setClientOpen((value) => !value)}><div className="section-title"><span>01</span><div><h2>{meta.client || 'Cliente opcional'}</h2><p>{clientOpen ? 'Datos que aparecerán en la propuesta.' : 'Podés cotizar sin completar datos.'}</p></div></div><strong>{clientOpen ? 'Ocultar' : 'Agregar datos'}</strong></button>
              {clientOpen && <div className="client-fields">
                <label className="crm-client-picker">Empresa o cliente<input list="crm-clients" value={meta.client} onChange={(e) => pickClient(e.target.value)} placeholder={clients.length ? `Escribí para buscar entre ${clients.length} empresas del CRM` : 'Razón social o nombre'} />
                  <datalist id="crm-clients">{clients.map((client) => <option key={client.id} value={client.company}>{client.contact || ''}</option>)}</datalist>
                  {meta.client.trim() && <span className="crm-client-status">{matchingClient ? (matchingClient.origin === 'mio' ? 'Está en tus empresas del CRM: al guardar se marca "Coticé hoy".' : 'Está en el directorio del equipo: al guardar se suma a tus empresas y se marca "Coticé hoy".') : <>No está en el CRM. <button type="button" className="link-action" onClick={addToCrm}>Agregar al CRM</button></>}</span>}
                  {crmNotice && <span className="crm-client-status ok">{crmNotice}</span>}
                </label>
                <label>Persona de contacto<input value={meta.contact} onChange={(e) => updateMeta('contact', e.target.value)} placeholder="Nombre y apellido" /></label>
                <label>WhatsApp<input value={meta.phone} onChange={(e) => updateMeta('phone', e.target.value)} placeholder="54911..." /></label>
                <label>Email<input type="email" value={meta.email} onChange={(e) => updateMeta('email', e.target.value)} placeholder="cliente@empresa.com" /></label>
                <label>Validez<select value={meta.validDays} onChange={(e) => updateMeta('validDays', Number(e.target.value))}><option value={3}>3 días</option><option value={7}>7 días</option><option value={10}>10 días</option><option value={15}>15 días</option><option value={30}>30 días</option></select></label>
              </div>}
              {clientOpen && <CustomerHistoryCard names={[meta.client, matchingClient?.company ?? '', matchingClient?.legalName ?? '']} quotes={savedQuotes} currentNumber={meta.number} repeatReady={Boolean(catalogForSuggestions)} onRepeat={repeatQuote} />}
            </div>
            <QuoteTemplates templates={templates} canSave={lines.length > 0} ready={Boolean(catalogForSuggestions)} onSave={saveTemplate} onUse={useTemplate} onDelete={deleteTemplate} />
            {activePriceChanges.length > 0 && (
              <aside className="price-banner" role="alert" aria-label="Alertas de precio">
                <div><strong>Hay precios que cambiaron desde que se armó esta cotización</strong><span>{priceChangeSummary(activePriceChanges)}.</span></div>
                <ul>{activePriceChanges.map((change) => <li key={change.lineId}><b>{change.name}</b> <small>{change.sku}</small> {change.kind === 'discontinuado' ? <em>ya no está en el catálogo</em> : change.kind === 'sin_precio' ? <em>sin precio vigente (antes {money(change.before ?? 0, 'USD')})</em> : <em>{money(change.before ?? 0, 'USD')} → {money(change.after ?? 0, 'USD')}{change.pct !== null && ` (${change.pct > 0 ? '+' : ''}${change.pct}%)`}</em>}</li>)}</ul>
                <button type="button" className="secondary-action" onClick={refreshPrices}>Actualizar precios de hoy</button>
              </aside>
            )}
            <div className="quote-items-heading"><div className="section-title products-title"><span>02</span><div><h2>Ítems a cotizar</h2><p>Productos, cantidades y precios aplicados.</p></div></div><button className="secondary-action" onClick={() => setProductPickerOpen((value) => !value)}>{productPickerOpen ? 'Cerrar buscador' : '+ Agregar productos'}</button></div>
            {productPickerOpen && <section className="quote-product-picker"><CatalogBrowser title="Buscar y agregar productos" onAdd={add} minimumSearchLength={3} exchangeRate={meta.exchangeRate} /></section>}
            {lines.length === 0 ? <button className="quote-empty quote-empty-action quote-empty-main" onClick={() => setProductPickerOpen(true)}><strong>+ Agregar el primer producto</strong><span>Buscá por nombre o SKU; los resultados aparecen desde 3 caracteres.</span></button> : <div className="quote-lines quote-lines-main">{groupLinesByFamily(lines).map((group) => {
              const subtotals = groupSubtotalsByCurrency(group.lines, meta.priceMode, rules, lines, meta.exchangeRate)
              return (
              <section className="quote-line-group" key={group.family}>
                <header className="quote-line-group-header">
                  <span>{group.family}</span>
                  <small>{group.lines.length} ítem{group.lines.length === 1 ? '' : 's'}{subtotals.size > 0 && ' · ' + [...subtotals].map(([currency, amount]) => money(amount, currency)).join(' + ')}</small>
                </header>
                {group.lines.map((line) => {
              const details = linePricingDetails(line, meta.priceMode, rules, lines, meta.exchangeRate)
              const price = details.price
              const exceedsApprovedStock = line.variant.approvedStock && line.quantity > line.variant.approvedStock.quantity
              const discountPercent = lineDiscountPercent(line)
              const discountedUnit = lineUnitAmountAfterDiscount(price, line)
              return <article className="quote-line quote-line-main" key={line.id}><div className="quote-line-identity"><ProductThumb photoPath={line.photoPath} name={line.productName} size="sm" /><div><strong>{line.productName}</strong><span className="quote-line-meta">{line.variant.sku} · {line.brand} · {details.priceLabel}</span></div></div><label className="quote-line-quantity">Cantidad<input type="number" min="0.01" step="0.01" value={line.quantity} onChange={(e) => setLines((current) => current.map((item) => item.id === line.id ? { ...item, quantity: Math.max(.01, Number(e.target.value) || .01) } : item))} /></label><div className="quote-line-price">{canAdjustCommercialTerms && price && <label className="quote-line-discount">Desc. %<input type="number" min="0" max="100" value={discountPercent || ''} placeholder="0" onChange={(e) => setLines((current) => current.map((item) => item.id === line.id ? { ...item, discountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } : item))} /></label>}<span>{price ? (discountPercent > 0 ? <><s>{money(price.amount, price.currency)}</s> {money(discountedUnit!, price.currency)}</> : money(price.amount, price.currency)) : 'Precio pendiente'} / {line.variant.unit}</span>{price && <small>Neto {money((details.netUnitAmount ?? 0) * details.unitsPerPack, price.currency)} + IVA {(price.vatRate * 100).toFixed(0)}%</small>}<strong>{price ? money(discountedUnit! * line.quantity, price.currency) : '—'}</strong></div><button className="remove-line" aria-label={`Quitar ${line.productName}`} onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))}>×</button>{exceedsApprovedStock && <div className="stock-warning quote-line-message">Cantidad supera el último saldo aprobado ({line.variant.approvedStock!.quantity} {line.variant.approvedStock!.unit}). Confirmar disponibilidad.</div>}{line.variant.internal_note && <details className="note-toggle quote-line-message"><summary className="note-icon" aria-label="Ver consejo de uso">i</summary><p className="product-note">{line.variant.internal_note}</p></details>}<details className="price-details"><summary>Ver cálculo</summary><p><strong>{details.physicalUnits} unidades físicas.</strong> {details.condition} {details.outcome}</p></details></article>
                })}
              </section>
              )
            })}</div>}
            {togetherSuggestions.length > 0 && (
              <aside className="together-suggestions" aria-label="Se suele cotizar junto">
                <div><span className="eyebrow">Sugerido por tu historial</span><h3>Se suele cotizar junto con esto</h3></div>
                <ul>
                  {togetherSuggestions.map((item) => (
                    <li key={item.productId}>
                      <ProductThumb photoPath={item.product.photo_path} name={item.product.name} size="sm" />
                      <span><strong>{item.product.name}</strong><small>{item.variant.sku} · en {item.together} cotizaciones anteriores ({Math.round(item.share * 100)}%)</small></span>
                      <button type="button" onClick={() => add(item.variant, item.product)}>+ Agregar</button>
                    </li>
                  ))}
                </ul>
              </aside>
            )}
          </section>

          <section className="quote-rail" id="quote-summary">
            <div className="rail-title"><div><span className="eyebrow">Resumen</span><h2>{meta.client || 'Cotización sin cliente'}</h2></div><span className="line-count">{lines.length}</span></div>
            <p className="rail-context">{lines.length === 0 ? 'Agregá productos para calcular la cotización.' : `${lines.length} renglón${lines.length === 1 ? '' : 'es'} · valores finales con IVA incluido.`}</p>

            <div className="commercial-controls">
              <label>Política de precios<select value={meta.priceMode} onChange={(e) => updateMeta('priceMode', e.target.value as PriceMode)}><option value="automatico">Reglas comerciales automáticas</option><option value="consumidor_final">Forzar consumidor final</option><option value="mayorista">Forzar mayorista</option></select><small className="exchange-source">{meta.priceMode === 'automatico' ? automaticPricingSummary(lines, totals.appliedPriceMode, rules) : `Aplicada: ${totals.appliedPriceMode === 'mayorista' ? 'Mayorista' : 'Consumidor final'}`}</small></label>
              <label className="compact-control payment-control">Forma de pago<div className="inline-control"><select value={meta.paymentMethod} onChange={(e) => selectPaymentPolicy(e.target.value as PaymentMethod)}>{paymentPolicies.map((policy) => <option key={policy.id} value={policy.id}>{policy.name}</option>)}</select>{meta.paymentMethod === 'cheque' && <select aria-label="Plazo del cheque" value={meta.paymentTermDays ?? 0} onChange={(e) => updateMeta('paymentTermDays', Number(e.target.value))}>{[0, 15, 30, 45, 60, 90, 120].map((days) => <option key={days} value={days}>{days} días</option>)}</select>}</div></label>
              <label className="compact-control status-control">Estado<select value={meta.status} onChange={(e) => updateMeta('status', e.target.value as QuoteMeta['status'])}><option value="borrador">Borrador</option><option value="enviada">Enviada</option><option value="aceptada">Aceptada</option><option value="rechazada">Rechazada</option></select></label>
              <label className="compact-control exchange-control">Tipo de cambio<div className="exchange-pill"><span>TC</span>{exchangeMode === 'manual' ? <input aria-label="Tipo de cambio manual ARS/USD" type="number" min="0" value={meta.exchangeRate} onChange={(e) => { updateMeta('exchangeRate', Number(e.target.value)); setExchangeInfo({ source: 'Manual', fetchedAt: '', loading: false, error: '' }) }} /> : <strong>{meta.exchangeRate || '—'}</strong>}<button type="button" onClick={() => exchangeMode === 'automatico' ? setExchangeMode('manual') : refreshAutomaticExchange()}>{exchangeMode === 'automatico' ? 'BNA' : 'manual'}</button>{exchangeMode === 'manual' && <button type="button" aria-label="Volver a tipo de cambio automático" onClick={refreshAutomaticExchange}>↻</button>}</div></label>
              <label className="compact-control discount-control">Descuento<div className="discount-pill"><input aria-label="Descuento porcentual" type="number" min="0" max="100" value={meta.discountPercent} disabled={!canAdjustCommercialTerms} onChange={(e) => updateMeta('discountPercent', Number(e.target.value))} /><span>%</span></div></label>
              <label className="full-field">Observaciones<textarea rows={3} value={meta.notes} onChange={(e) => updateMeta('notes', e.target.value)} placeholder="Entrega, aplicación, condición especial..." /></label>
            </div>

            {rulesStatus === 'error' && <p className="quote-warning">Reglas comerciales no disponibles</p>}
            {totals.currencies.size > 1 && <p className="quote-warning">Hay precios base en monedas distintas. Separá la cotización o normalizá las listas.</p>}
            {totals.pendingLines > 0 && <p className="quote-warning">{totals.pendingLines} renglón/es sin precio aplicable para esa cantidad.</p>}
            {stockWarnings.length > 0 && <p className="quote-warning">{stockWarnings.length} renglón/es superan el último stock aprobado. La cotización puede continuar, pero hay que confirmar disponibilidad.</p>}
            <div className="quote-totals"><div><span>Subtotal final</span><strong>{money(totals.subtotal, sourceCurrency)}</strong></div>{totals.discount > 0 && <div><span>Descuento</span><strong>− {money(totals.discount, sourceCurrency)}</strong></div>}{totals.surcharge > 0 && <div><span>Recargo</span><strong>{money(totals.surcharge, sourceCurrency)}</strong></div>}<div><span>IVA incluido</span><strong>{money(totals.vat, sourceCurrency)}</strong></div><div className="grand-total"><span>Total {meta.outputCurrency}</span><strong><AnimatedMoney amount={totals.convertedTotal} currency={meta.outputCurrency} /></strong></div>{sourceCurrency === 'USD' && meta.exchangeRate > 0 && <><div className="peso-equivalent"><span>Equivalente estimado en pesos</span><strong>{money(totals.total * meta.exchangeRate, 'ARS')}</strong></div><small className="exchange-legend">USD {money(totals.total, 'USD')} × {money(meta.exchangeRate, 'ARS')} por dólar. {exchangeInfo.loading ? 'Actualizando cotización…' : exchangeInfo.error || exchangeInfo.source}.</small></>}</div>
            <div className="autosave-note" aria-live="polite">✓ Borrador protegido automáticamente en este equipo · {quoteSyncStatus === 'compartido' ? 'historial compartido activo' : quoteSyncStatus === 'guardando' ? 'sincronizando…' : 'guardado compartido pendiente'}</div>
            <div className="rail-actions"><button onClick={() => save()}>Solo guardar</button><button onClick={() => setPreviewOpen(true)} disabled={!canPreview}>Vista previa</button><button onClick={openWhatsApp} disabled={!canPreview}>WhatsApp</button><button className="primary-action" onClick={saveAndStartNew} disabled={lines.length === 0}>{editingSavedQuote ? 'Guardar cambios y crear otra' : 'Guardar y crear otra'}</button><button className="secondary" onClick={closeWithoutSaving}>Cerrar sin guardar</button></div>
          </section>
        </main>
      )}

      {lastAdded && <div className="add-toast" role="status">✓ {lastAdded}</div>}
      {activeSection === 'cotizacion' && lines.length > 0 && (
        <div className="active-quote-bar" role="region" aria-label="Total de la cotización">
          <span>{lines.length} producto{lines.length === 1 ? '' : 's'}</span>
          <strong>{money(totals.convertedTotal, meta.outputCurrency)}</strong>
          <a href="#quote-summary">Ver resumen ↓</a>
        </div>
      )}
      {activeSection === 'catalogo' && lines.length > 0 && <button className="mobile-quote-bar" onClick={() => setActiveSection('cotizacion')}><span>{lines.length} producto{lines.length === 1 ? '' : 's'}</span><strong>{money(totals.convertedTotal, meta.outputCurrency)}</strong><b>Ver cotización →</b></button>}

      {previewOpen && <QuotePreview quote={snapshot()} rules={rules} photos={photoByProduct} onClose={() => setPreviewOpen(false)} />}
      {whatsappOpen && <Modal label="Elegir número de WhatsApp" onClose={() => setWhatsappOpen(false)}><section className="admin-confirm"><h2>Enviar cotización por WhatsApp</h2><p className="muted">Elegí uno de los números guardados o agregá otro sin borrar los anteriores.</p>{meta.status === 'borrador' && <p className="muted small">Al continuar la cotización se guarda y queda como <strong>Enviada</strong>, y se crea el seguimiento en el CRM.</p>}{availablePhones.length > 0 ? <div className="stack">{availablePhones.map((phone) => <label key={phone}><input type="radio" name="whatsapp-phone" checked={whatsappPhone === phone} onChange={() => setWhatsappPhone(phone)} /> {phone}</label>)}</div> : <p className="quote-warning">Este cliente todavía no tiene teléfonos guardados.</p>}<label>Agregar número<input value={newWhatsappPhone} onChange={(event) => setNewWhatsappPhone(event.target.value)} placeholder="Ej. 11 5555-1234" /></label>{!matchingClient && newWhatsappPhone && <p className="quote-warning">Elegí primero una empresa del CRM para guardar el número en su ficha.</p>}<div className="admin-actions"><button onClick={() => setWhatsappOpen(false)}>Cancelar</button><button disabled={!matchingClient || newWhatsappPhone.replace(/\D/g, '').length < 8} onClick={saveNewPhone}>Guardar número</button><button className="primary-action inline" disabled={!whatsappPhone} onClick={() => sendWhatsApp()}>Continuar a WhatsApp</button></div></section></Modal>}
    </div>
  )
}
