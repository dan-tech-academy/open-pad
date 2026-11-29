import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, clock, vnd, type Category, type Item, type Order } from './api'
import { NoImage } from './NoImage'

type Menu = { shopName: string; tableName: string; categories: Category[]; items: Item[] }
type Cart = Record<string, number>

export function Guest({ token }: { token: string }) {
  const cartKey = `op_cart_${token}`
  const [menu, setMenu] = useState<Menu | null>(null)
  const [error, setError] = useState('')
  const [cart, setCart] = useState<Cart>(() => {
    try {
      return JSON.parse(localStorage.getItem(cartKey) ?? '{}') as Cart
    } catch {
      return {}
    }
  })
  const [view, setView] = useState<'menu' | 'cart' | 'orders'>('menu')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [justSent, setJustSent] = useState(false)
  const [orders, setOrders] = useState<{ orders: Order[]; total: number }>({ orders: [], total: 0 })

  const loadMenu = useCallback(
    () => api<Menu>(`/public/menu?t=${token}`).then((m) => { setMenu(m); document.title = `${m.tableName} · ${m.shopName}` }, (e: Error) => setError(e.message)),
    [token],
  )
  const loadOrders = useCallback(() => api<{ orders: Order[]; total: number }>(`/public/orders?t=${token}`).then(setOrders, () => {}), [token])

  useEffect(() => { void loadMenu(); void loadOrders() }, [loadMenu, loadOrders])
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void loadOrders() }, 6000)
    return () => clearInterval(id)
  }, [loadOrders])
  useEffect(() => localStorage.setItem(cartKey, JSON.stringify(cart)), [cart, cartKey])

  const lines = useMemo(() => {
    if (!menu) return []
    return Object.entries(cart).flatMap(([id, qty]) => {
      const item = menu.items.find((i) => i.id === id)
      return item && qty > 0 ? [{ item, qty }] : []
    })
  }, [cart, menu])
  const count = lines.reduce((s, l) => s + l.qty, 0)
  const total = lines.reduce((s, l) => s + l.qty * l.item.price, 0)

  const change = (id: string, delta: number) =>
    setCart((c) => {
      const qty = Math.min(99, Math.max(0, (c[id] ?? 0) + delta))
      const next = { ...c }
      if (qty) next[id] = qty
      else delete next[id]
      return next
    })

  const send = async () => {
    setSending(true)
    setSendError('')
    try {
      await api('/public/orders', 'POST', { t: token, note, items: lines.map((l) => ({ id: l.item.id, qty: l.qty })) })
      setCart({})
      setNote('')
      setJustSent(true)
      await loadOrders()
      setView('orders')
    } catch (e) {
      setSendError((e as Error).message)
      void loadMenu()
    } finally {
      setSending(false)
    }
  }

  if (error) return <div className="center"><div className="card auth"><h1>Không mở được menu</h1><p className="error">{error}</p></div></div>
  if (!menu) return <div className="center muted">Đang tải menu…</div>

  const cats = menu.categories.filter((c) => menu.items.some((i) => i.categoryId === c.id))

  return (
    <div className="guest">
      <header className="guest-head">
        <div>
          <div className="shop">{menu.shopName}</div>
          <div className="table-name">{menu.tableName}</div>
        </div>
        {orders.orders.length > 0 && view === 'menu' && (
          <button className="btn small" onClick={() => { setJustSent(false); setView('orders') }}>Món đã gọi ({orders.orders.length})</button>
        )}
        {view !== 'menu' && <button className="btn small" onClick={() => setView('menu')}>← Menu</button>}
      </header>

      {view === 'menu' && (
        <>
          {cats.length > 1 && (
            <nav className="cat-nav">
              {cats.map((c) => (
                <a key={c.id} href={`#c-${c.id}`}>{c.name}</a>
              ))}
            </nav>
          )}
          <main className="menu">
            {cats.length === 0 && <p className="muted pad">Quán chưa có món nào.</p>}
            {cats.map((c) => (
              <section key={c.id} id={`c-${c.id}`}>
                <h2>{c.name}</h2>
                {menu.items.filter((i) => i.categoryId === c.id).map((i) => (
                  <article key={i.id} className={`dish${i.available ? '' : ' off'}`}>
                    {i.image ? <img src={i.image} alt="" loading="lazy" /> : <NoImage />}
                    <div className="dish-body">
                      <div className="dish-name">{i.name}</div>
                      {i.description && <div className="dish-desc">{i.description}</div>}
                      <div className="dish-foot">
                        <span className="price">{vnd(i.price)}</span>
                        {!i.available ? (
                          <span className="tag">Hết món</span>
                        ) : cart[i.id] ? (
                          <Stepper qty={cart[i.id]} onChange={(d) => change(i.id, d)} />
                        ) : (
                          <button className="add" aria-label={`Thêm ${i.name}`} onClick={() => change(i.id, 1)}>+</button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </main>
          {count > 0 && (
            <button className="cart-bar" onClick={() => setView('cart')}>
              <span>{count} món</span>
              <span>Xem giỏ · {vnd(total)}</span>
            </button>
          )}
        </>
      )}

      {view === 'cart' && (
        <main className="sheet">
          <h2>Giỏ của bạn</h2>
          {lines.length === 0 && <p className="muted">Giỏ đang trống.</p>}
          {lines.map(({ item, qty }) => (
            <div key={item.id} className="line">
              <div>
                <div className="dish-name">{item.name}</div>
                <div className="muted">{vnd(item.price)}{!item.available && ' · Hết món'}</div>
              </div>
              <Stepper qty={qty} onChange={(d) => change(item.id, d)} />
            </div>
          ))}
          {lines.length > 0 && (
            <>
              <label>Ghi chú cho quán
                <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} placeholder="Ví dụ: ít cay, không hành" />
              </label>
              <div className="total-row"><span>Tạm tính</span><strong>{vnd(total)}</strong></div>
              {sendError && <p className="error">{sendError}</p>}
              <button className="btn primary block big" disabled={sending} onClick={send}>{sending ? 'Đang gửi…' : 'Gửi order'}</button>
            </>
          )}
        </main>
      )}

      {view === 'orders' && (
        <main className="sheet">
          {justSent && <div className="notice">Đã gửi order. Nhân viên sẽ mang món ra bàn.</div>}
          <h2>Món đã gọi</h2>
          {orders.orders.length === 0 && <p className="muted">Chưa có order nào.</p>}
          {orders.orders.map((o) => (
            <div key={o.id} className="order">
              <div className="order-head">
                <span>{clock(o.createdAt)}</span>
                <span className={`tag ${o.status}`}>{o.status === 'served' ? 'Đã mang ra' : 'Đang chuẩn bị'}</span>
              </div>
              {o.items.map((l, i) => (
                <div key={i} className="order-line"><span>{l.qty} × {l.name}</span><span>{vnd(l.qty * l.price)}</span></div>
              ))}
              {o.note && <div className="note">Ghi chú: {o.note}</div>}
            </div>
          ))}
          {orders.orders.length > 0 && <div className="total-row"><span>Tổng cộng</span><strong>{vnd(orders.total)}</strong></div>}
          <button className="btn primary block big" onClick={() => setView('menu')}>Gọi thêm món</button>
        </main>
      )}
    </div>
  )
}

function Stepper({ qty, onChange }: { qty: number; onChange: (delta: number) => void }) {
  return (
    <div className="stepper">
      <button aria-label="Bớt" onClick={() => onChange(-1)}>−</button>
      <span>{qty}</span>
      <button aria-label="Thêm" onClick={() => onChange(1)}>+</button>
    </div>
  )
}
