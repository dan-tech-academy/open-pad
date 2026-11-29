import QRCode from 'qrcode'
import { useCallback, useEffect, useState } from 'react'
import { api, vnd, type Category, type Item, type Table } from './api'
import { NoImage } from './NoImage'

type Data = { categories: Category[]; items: Item[]; tables: Table[] }
type Tab = 'menu' | 'tables' | 'settings'

async function resizeImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không đọc được ảnh'))), 'image/jpeg', 0.82),
  )
}

export function Admin({ shopName, onLogout, onShopName }: { shopName: string; onLogout: () => void; onShopName: (name: string) => void }) {
  const [tab, setTab] = useState<Tab>('menu')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')

  const reload = useCallback(() => api<Data>('/admin/data').then(setData, (e: Error) => setError(e.message)), [])
  useEffect(() => { void reload() }, [reload])

  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    }
    await reload()
  }

  return (
    <div className="back">
      <header className="top no-print">
        <div><strong>{shopName}</strong><span className="muted"> · Quản lý</span></div>
        <div className="top-actions">
          <a className="btn small" href="/staff">Màn hình phục vụ</a>
          <button className="btn small" onClick={onLogout}>Thoát</button>
        </div>
      </header>
      <nav className="tabs no-print">
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}>Menu</button>
        <button className={tab === 'tables' ? 'on' : ''} onClick={() => setTab('tables')}>Bàn và mã QR</button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>Cài đặt</button>
      </nav>
      <main className="content">
        {error && <p className="error no-print">{error}</p>}
        {!data && !error && <p className="muted">Đang tải…</p>}
        {data && tab === 'menu' && <MenuTab data={data} run={run} />}
        {data && tab === 'tables' && <TablesTab data={data} run={run} shopName={shopName} />}
        {tab === 'settings' && <SettingsTab shopName={shopName} onShopName={onShopName} />}
      </main>
    </div>
  )
}

type Run = (fn: () => Promise<unknown>) => Promise<void>

function MenuTab({ data, run }: { data: Data; run: Run }) {
  const [newCat, setNewCat] = useState('')
  const [editing, setEditing] = useState<Partial<Item> | null>(null)

  const move = (index: number, delta: number) => {
    const ids = data.categories.map((c) => c.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + delta, 0, id)
    void run(() => api('/admin/categories/order', 'POST', { ids }))
  }
  const rename = (c: Category) => {
    const name = window.prompt('Tên danh mục', c.name)?.trim()
    if (name && name !== c.name) void run(() => api(`/admin/categories/${c.id}`, 'PUT', { name }))
  }

  return (
    <>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          void run(() => api('/admin/categories', 'POST', { name: newCat })).then(() => setNewCat(''))
        }}
      >
        <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Tên danh mục mới, ví dụ: Món chính" maxLength={60} required />
        <button className="btn primary">Thêm danh mục</button>
      </form>
      {data.categories.length === 0 && <p className="muted">Bắt đầu bằng việc tạo một danh mục, sau đó thêm món vào.</p>}
      {data.categories.map((c, index) => {
        const items = data.items.filter((i) => i.categoryId === c.id)
        return (
          <section key={c.id} className="card cat">
            <div className="cat-head">
              <h2>{c.name} <span className="muted">({items.length})</span></h2>
              <div className="row tight">
                <button className="btn small" disabled={index === 0} onClick={() => move(index, -1)} aria-label="Lên">↑</button>
                <button className="btn small" disabled={index === data.categories.length - 1} onClick={() => move(index, 1)} aria-label="Xuống">↓</button>
                <button className="btn small" onClick={() => rename(c)}>Đổi tên</button>
                <button className="btn small danger" onClick={() => { if (window.confirm(`Xóa danh mục "${c.name}"?`)) void run(() => api(`/admin/categories/${c.id}`, 'DELETE')) }}>Xóa</button>
              </div>
            </div>
            {items.map((i) => (
              <div key={i.id} className={`item-row${i.available ? '' : ' off'}`}>
                {i.image ? <img src={i.image} alt="" /> : <NoImage />}
                <div className="grow">
                  <div className="dish-name">{i.name}</div>
                  <div className="muted">{vnd(i.price)}</div>
                </div>
                <label className="switch">
                  <input type="checkbox" checked={i.available} onChange={(e) => void run(() => api(`/admin/items/${i.id}/available`, 'POST', { available: e.target.checked }))} />
                  <span>{i.available ? 'Còn món' : 'Hết món'}</span>
                </label>
                <button className="btn small" onClick={() => setEditing(i)}>Sửa</button>
              </div>
            ))}
            <button className="btn small" onClick={() => setEditing({ categoryId: c.id, available: true })}>+ Thêm món</button>
          </section>
        )
      })}
      {editing && <ItemDialog item={editing} categories={data.categories} run={run} onClose={() => setEditing(null)} />}
    </>
  )
}

function ItemDialog({ item, categories, run, onClose }: { item: Partial<Item>; categories: Category[]; run: Run; onClose: () => void }) {
  const [name, setName] = useState(item.name ?? '')
  const [price, setPrice] = useState(item.price?.toString() ?? '')
  const [description, setDescription] = useState(item.description ?? '')
  const [categoryId, setCategoryId] = useState(item.categoryId ?? categories[0]?.id ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [removeImage, setRemoveImage] = useState(false)
  const [busy, setBusy] = useState(false)

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    void run(async () => {
      const body = { name, price: Number(price), description, categoryId, available: item.available ?? true }
      const id = item.id ?? (await api<{ id: string }>('/admin/items', 'POST', body)).id
      if (item.id) await api(`/admin/items/${id}`, 'PUT', body)
      if (file) await api(`/admin/items/${id}/image`, 'PUT', await resizeImage(file))
      else if (removeImage) await api(`/admin/items/${id}/image`, 'DELETE')
    }).then(onClose)
  }
  const remove = () => {
    if (window.confirm(`Xóa món "${item.name}"?`)) void run(() => api(`/admin/items/${item.id}`, 'DELETE')).then(onClose)
  }

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="card dialog" onSubmit={save}>
        <h2>{item.id ? 'Sửa món' : 'Thêm món'}</h2>
        <label>Tên món<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus required /></label>
        <label>Giá (đ)<input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} placeholder="45000" required /></label>
        <label>Danh mục
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Mô tả (không bắt buộc)<textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} /></label>
        <label>Ảnh món (không bắt buộc)
          <input type="file" accept="image/*" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRemoveImage(false) }} />
        </label>
        {item.image && !file && (
          <label className="switch"><input type="checkbox" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} /><span>Xóa ảnh hiện tại</span></label>
        )}
        <div className="row end">
          {item.id && <button type="button" className="btn danger" onClick={remove}>Xóa món</button>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </div>
  )
}

function TablesTab({ data, run, shopName }: { data: Data; run: Run; shopName: string }) {
  const [name, setName] = useState('')
  const [qr, setQr] = useState<Record<string, string>>({})
  const url = (t: Table) => `${window.location.origin}/t/${t.token}`

  useEffect(() => {
    let alive = true
    void Promise.all(data.tables.map(async (t) => [t.id, await QRCode.toDataURL(url(t), { width: 480, margin: 1 })] as const)).then((pairs) => {
      if (alive) setQr(Object.fromEntries(pairs))
    })
    return () => { alive = false }
  }, [data.tables])

  const suggestion = `Bàn ${data.tables.length + 1}`
  return (
    <>
      <form
        className="row no-print"
        onSubmit={(e) => {
          e.preventDefault()
          void run(() => api('/admin/tables', 'POST', { name: name || suggestion })).then(() => setName(''))
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={suggestion} maxLength={40} />
        <button className="btn primary">Thêm bàn</button>
        {data.tables.length > 0 && <button type="button" className="btn" onClick={() => window.print()}>In tất cả mã QR</button>}
      </form>
      {data.tables.length === 0 && <p className="muted">Chưa có bàn nào. Thêm bàn để lấy mã QR dán lên bàn.</p>}
      <div className="qr-grid">
        {data.tables.map((t) => (
          <section key={t.id} className="card qr-card">
            <div className="qr-shop">{shopName}</div>
            <h2>{t.name}</h2>
            {qr[t.id] ? <img src={qr[t.id]} alt={`Mã QR ${t.name}`} /> : <div className="qr-wait" />}
            <div className="qr-hint">Quét mã để xem menu và gọi món</div>
            <div className="row tight center-row no-print">
              <a className="btn small" href={url(t)} target="_blank" rel="noreferrer">Mở thử</a>
              <button className="btn small" onClick={() => { const n = window.prompt('Tên bàn', t.name)?.trim(); if (n && n !== t.name) void run(() => api(`/admin/tables/${t.id}`, 'PUT', { name: n })) }}>Đổi tên</button>
              <button className="btn small" onClick={() => { if (window.confirm('Tạo mã QR mới? Mã cũ đã in sẽ không dùng được nữa.')) void run(() => api(`/admin/tables/${t.id}/rotate`, 'POST')) }}>Đổi mã</button>
              <button className="btn small danger" onClick={() => { if (window.confirm(`Xóa ${t.name}?`)) void run(() => api(`/admin/tables/${t.id}`, 'DELETE')) }}>Xóa</button>
            </div>
          </section>
        ))}
      </div>
    </>
  )
}

function SettingsTab({ shopName, onShopName }: { shopName: string; onShopName: (name: string) => void }) {
  const [name, setName] = useState(shopName)
  const [pin, setPin] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const save = (body: Record<string, string>, done: () => void) => async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api('/admin/settings', 'PUT', body)
      done()
      setMessage({ ok: true, text: 'Đã lưu.' })
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message })
    }
  }

  return (
    <div className="settings">
      {message && <p className={message.ok ? 'notice' : 'error'}>{message.text}</p>}
      <form className="card" onSubmit={save({ shopName: name }, () => onShopName(name.trim()))}>
        <h2>Tên quán</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
        <button className="btn primary">Lưu</button>
      </form>
      <form className="card" onSubmit={save({ pin }, () => setPin(''))}>
        <h2>Mã PIN phục vụ</h2>
        <p className="muted">Đổi mã PIN sẽ đăng xuất mọi thiết bị phục vụ.</p>
        <input inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4 đến 8 chữ số" maxLength={8} required />
        <button className="btn primary">Đổi mã PIN</button>
      </form>
      <form className="card" onSubmit={save({ currentPassword, password }, () => { setCurrentPassword(''); setPassword('') })}>
        <h2>Mật khẩu quản lý</h2>
        <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Mật khẩu hiện tại" required />
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mật khẩu mới, từ 8 ký tự" minLength={8} required />
        <button className="btn primary">Đổi mật khẩu</button>
      </form>
    </div>
  )
}
