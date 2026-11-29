import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, clock, vnd, type BoardTable } from './api'

function beep() {
  try {
    const ctx = new AudioContext()
    const play = (at: number, freq: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.25, ctx.currentTime + at)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.3)
      osc.connect(gain).connect(ctx.destination)
      osc.start(ctx.currentTime + at)
      osc.stop(ctx.currentTime + at + 0.3)
    }
    play(0, 880)
    play(0.2, 1175)
    setTimeout(() => void ctx.close(), 1000)
  } catch {
    // no audio available
  }
}

export function Staff({ shopName, isAdmin, onLogout }: { shopName: string; isAdmin: boolean; onLogout: () => void }) {
  const [tables, setTables] = useState<BoardTable[] | null>(null)
  const [error, setError] = useState('')
  const [sound, setSound] = useState(() => localStorage.getItem('op_sound') !== 'off')
  const seen = useRef<Set<string> | null>(null)
  const soundRef = useRef(sound)
  soundRef.current = sound

  const load = useCallback(async () => {
    try {
      const { tables } = await api<{ tables: BoardTable[] }>('/staff/board')
      const pending = tables.flatMap((t) => t.orders.filter((o) => o.status === 'new').map((o) => o.id))
      if (seen.current && soundRef.current && pending.some((id) => !seen.current!.has(id))) beep()
      seen.current = new Set(pending)
      setTables(tables)
      setError('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) window.location.reload()
      else setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
    const id = setInterval(() => { if (!document.hidden) void load() }, 3000)
    const onVisible = () => { if (!document.hidden) void load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [load])

  const act = async (path: string) => {
    try {
      await api(path, 'POST')
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
  }
  const close = (t: BoardTable) => {
    const warn = t.pending ? `\nCòn ${t.pending} order chưa mang ra.` : ''
    if (window.confirm(`Đóng ${t.name}? Tổng tiền: ${vnd(t.total)}.${warn}`)) void act(`/staff/tables/${t.id}/close`)
  }
  const toggleSound = () => {
    const next = !sound
    setSound(next)
    localStorage.setItem('op_sound', next ? 'on' : 'off')
    if (next) beep()
  }

  const busy = (tables ?? []).filter((t) => t.openedAt !== null).sort((a, b) => b.pending - a.pending || (a.openedAt ?? 0) - (b.openedAt ?? 0))
  const free = (tables ?? []).filter((t) => t.openedAt === null)
  const pendingTotal = busy.reduce((s, t) => s + t.pending, 0)

  return (
    <div className="back">
      <header className="top">
        <div><strong>{shopName}</strong><span className="muted"> · Phục vụ</span></div>
        <div className="top-actions">
          <button className="btn small" onClick={toggleSound}>{sound ? 'Âm báo: bật' : 'Âm báo: tắt'}</button>
          {isAdmin && <a className="btn small" href="/admin">Quản lý</a>}
          <button className="btn small" onClick={onLogout}>Thoát</button>
        </div>
      </header>
      <main className="content">
        {error && <p className="error">{error}</p>}
        {!tables && !error && <p className="muted">Đang tải…</p>}
        {tables && (
          <p className="summary">
            {pendingTotal ? <strong className="alert">{pendingTotal} order chờ mang ra</strong> : <span>Không có order nào đang chờ</span>}
            <span className="muted"> · {busy.length}/{tables.length} bàn có khách</span>
          </p>
        )}
        {tables && tables.length === 0 && <p className="muted">Chưa có bàn nào. Chủ quán tạo bàn trong trang Quản lý.</p>}
        <div className="board">
          {busy.map((t) => (
            <section key={t.id} className={`card tcard${t.pending ? ' hot' : ''}`}>
              <div className="tcard-head">
                <h2>{t.name}</h2>
                <span className="muted">từ {clock(t.openedAt!)}</span>
              </div>
              {t.orders.map((o) => (
                <div key={o.id} className={`order ${o.status}`}>
                  <div className="order-head">
                    <span>{clock(o.createdAt)}</span>
                    {o.status === 'served' ? <span className="tag served">Đã mang ra</span> : <span className="tag new">Mới</span>}
                  </div>
                  {o.items.map((l, i) => (
                    <div key={i} className="order-line"><span><b>{l.qty}</b> × {l.name}</span></div>
                  ))}
                  {o.note && <div className="note">Ghi chú: {o.note}</div>}
                  {o.status === 'new' && <button className="btn primary block" onClick={() => act(`/staff/orders/${o.id}/served`)}>Đã mang ra</button>}
                </div>
              ))}
              <div className="tcard-foot">
                <div className="total-row"><span>Tổng tiền</span><strong>{vnd(t.total)}</strong></div>
                <button className="btn block" onClick={() => close(t)}>Đóng bàn</button>
              </div>
            </section>
          ))}
        </div>
        {free.length > 0 && (
          <>
            <h3 className="muted">Bàn trống</h3>
            <div className="chips">{free.map((t) => <span key={t.id} className="chip">{t.name}</span>)}</div>
          </>
        )}
      </main>
    </div>
  )
}
