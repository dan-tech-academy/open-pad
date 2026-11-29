import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { api, type AppState, type Role } from './api'
import { Guest } from './Guest'

const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })))
const Staff = lazy(() => import('./Staff').then((m) => ({ default: m.Staff })))
const loading = <div className="center muted">Đang tải…</div>

export function App() {
  const path = window.location.pathname
  const guest = path.match(/^\/t\/([\w-]+)\/?$/)
  if (guest) return <Guest token={guest[1]} />
  return <Back area={path.startsWith('/admin') ? 'admin' : path.startsWith('/staff') ? 'staff' : 'home'} />
}

function Back({ area }: { area: 'admin' | 'staff' | 'home' }) {
  const [state, setState] = useState<AppState | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    api<AppState>('/state').then(setState, (e: Error) => setError(e.message))
  }, [])
  useEffect(reload, [reload])

  if (error) return <div className="center"><p className="error">{error}</p></div>
  if (!state) return loading
  if (!state.setup) return <Setup onDone={() => window.location.assign('/admin')} />

  const logout = async () => {
    await api('/logout', 'POST')
    window.location.assign('/')
  }
  if (area === 'admin') {
    if (state.role !== 'admin') return <Login role="admin" shopName={state.shopName} onDone={reload} />
    return <Suspense fallback={loading}><Admin shopName={state.shopName} onLogout={logout} onShopName={(shopName) => setState({ ...state, shopName })} /></Suspense>
  }
  if (area === 'staff') {
    if (!state.role) return <Login role="staff" shopName={state.shopName} onDone={reload} />
    return <Suspense fallback={loading}><Staff shopName={state.shopName} isAdmin={state.role === 'admin'} onLogout={logout} /></Suspense>
  }
  return (
    <div className="center">
      <div className="card auth">
        <Logo />
        <h1>{state.shopName}</h1>
        <p className="muted">Order tại bàn bằng mã QR</p>
        <a className="btn primary block" href="/staff">Màn hình phục vụ</a>
        <a className="btn block" href="/admin">Quản lý quán</a>
      </div>
    </div>
  )
}

export function Logo() {
  return <img className="logo" src="/favicon.svg" alt="" width={48} height={48} />
}

function Setup({ onDone }: { onDone: () => void }) {
  const [shopName, setShopName] = useState('')
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/setup', 'POST', { shopName, password, pin })
      onDone()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="center">
      <form className="card auth" onSubmit={submit}>
        <Logo />
        <h1>Thiết lập quán</h1>
        <p className="muted">Chỉ cần làm một lần.</p>
        <label>Tên quán<input value={shopName} onChange={(e) => setShopName(e.target.value)} placeholder="Ví dụ: Bún Chả Cô Ba" maxLength={60} required /></label>
        <label>Mật khẩu quản lý<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Từ 8 ký tự" minLength={8} required /></label>
        <label>Mã PIN cho phục vụ<input inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4 đến 8 chữ số" maxLength={8} required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary block" disabled={busy}>Bắt đầu</button>
      </form>
    </div>
  )
}

function Login({ role, shopName, onDone }: { role: Role; shopName: string; onDone: () => void }) {
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const admin = role === 'admin'
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/login', 'POST', { role, secret })
      onDone()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="center">
      <form className="card auth" onSubmit={submit}>
        <Logo />
        <h1>{shopName}</h1>
        <p className="muted">{admin ? 'Đăng nhập quản lý' : 'Đăng nhập phục vụ'}</p>
        {admin ? (
          <label>Mật khẩu<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoFocus required /></label>
        ) : (
          <label>Mã PIN<input className="pin" inputMode="numeric" type="password" value={secret} onChange={(e) => setSecret(e.target.value.replace(/\D/g, ''))} maxLength={8} autoFocus required /></label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn primary block" disabled={busy}>Đăng nhập</button>
        <a className="link" href={admin ? '/staff' : '/admin'}>{admin ? 'Tôi là phục vụ' : 'Tôi là quản lý'}</a>
      </form>
    </div>
  )
}
