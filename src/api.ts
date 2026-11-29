export type Role = 'admin' | 'staff'
export type Category = { id: string; name: string }
export type Item = {
  id: string
  categoryId: string
  name: string
  price: number
  description: string
  available: boolean
  image: string | null
}
export type Table = { id: string; name: string; token: string }
export type Order = {
  id: string
  note: string
  status: 'new' | 'served'
  createdAt: number
  items: { name: string; price: number; qty: number }[]
  total: number
}
export type BoardTable = { id: string; name: string; openedAt: number | null; orders: Order[]; total: number; pending: number }
export type AppState = { setup: boolean; shopName: string; role: Role | null }

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const isBlob = body instanceof Blob
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': isBlob ? body.type : 'application/json' },
      body: body === undefined ? undefined : isBlob ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Mất kết nối mạng. Vui lòng thử lại.', 0)
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new ApiError(data.error ?? 'Có lỗi xảy ra', res.status)
  return data as T
}

export const vnd = (n: number) => `${n.toLocaleString('vi-VN')}đ`
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
