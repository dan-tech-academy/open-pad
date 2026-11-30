import { env } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import app from '../worker/index'

const ORIGIN = 'https://quan.example'

type Json = Record<string, any>

function client() {
  let cookie = ''
  return async (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
    const isBytes = body instanceof Uint8Array
    const res = await app.request(
      ORIGIN + '/api' + path,
      {
        method,
        headers: {
          // Browsers send Origin on every write; same-origin writes must be accepted.
          ...(method !== 'GET' ? { Origin: ORIGIN } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body !== undefined && !isBytes ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : isBytes ? body : JSON.stringify(body),
      },
      env
    )
    const set = res.headers.get('Set-Cookie')
    if (set) cookie = set.split(';')[0]
    const isJson = res.headers.get('Content-Type')?.includes('json')
    return { status: res.status, res, json: (isJson ? await res.clone().json() : {}) as Json }
  }
}

const admin = client()
const staff = client()
const guest = client()

let catId = ''
let pho = ''
let tra = ''
let tableId = ''
let token = ''

const order = (items: Array<{ id: string; qty: number }>, note = '', t = token) =>
  guest('/public/orders', 'POST', { t, items, note })

beforeAll(async () => {
  expect((await admin('/state')).json).toMatchObject({ setup: false, role: null })
  expect((await admin('/setup', 'POST', { shopName: 'Quán Thử', password: 'matkhau123', pin: '1234' })).status).toBe(200)

  catId = (await admin('/admin/categories', 'POST', { name: 'Món chính' })).json.id
  pho = (await admin('/admin/items', 'POST', { categoryId: catId, name: 'Phở bò', price: 55000 })).json.id
  tra = (await admin('/admin/items', 'POST', { categoryId: catId, name: 'Trà đá', price: 5000 })).json.id
  tableId = (await admin('/admin/tables', 'POST', { name: 'Bàn 1' })).json.id
  token = (await admin('/admin/data')).json.tables[0].token
})

describe('thiết lập và đăng nhập', () => {
  it('chỉ thiết lập được một lần', async () => {
    const again = await client()('/setup', 'POST', { shopName: 'Kẻ lạ', password: 'matkhau999', pin: '9999' })
    expect(again.status).toBe(409)
    expect((await admin('/state')).json).toMatchObject({ setup: true, shopName: 'Quán Thử', role: 'admin' })
  })

  it('từ chối mật khẩu và PIN yếu', async () => {
    expect((await admin('/admin/settings', 'PUT', { pin: '12' })).status).toBe(400)
    expect((await admin('/admin/settings', 'PUT', { password: 'ngan', currentPassword: 'matkhau123' })).status).toBe(400)
  })

  it('chặn người chưa đăng nhập', async () => {
    const anon = client()
    expect((await anon('/admin/data')).status).toBe(401)
    expect((await anon('/staff/board')).status).toBe(401)
  })

  it('phục vụ đăng nhập bằng PIN và không vào được trang quản lý', async () => {
    expect((await staff('/login', 'POST', { role: 'staff', secret: '0000' })).status).toBe(401)
    expect((await staff('/login', 'POST', { role: 'staff', secret: '1234' })).status).toBe(200)
    expect((await staff('/staff/board')).status).toBe(200)
    expect((await staff('/admin/data')).status).toBe(403)
  })

  it('từ chối yêu cầu ghi đến từ trang web khác', async () => {
    const res = await staff(`/staff/tables/${tableId}/close`, 'POST', undefined, { Origin: 'https://evil.example' })
    expect(res.status).toBe(403)
  })
})

describe('khách order tại bàn', () => {
  it('mã QR sai thì không xem được menu', async () => {
    expect((await guest('/public/menu?t=khong-ton-tai')).status).toBe(404)
    expect((await order([{ id: pho, qty: 1 }], '', 'khong-ton-tai')).status).toBe(404)
  })

  it('xem menu theo mã QR của bàn', async () => {
    const menu = (await guest(`/public/menu?t=${token}`)).json
    expect(menu).toMatchObject({ shopName: 'Quán Thử', tableName: 'Bàn 1' })
    expect(menu.items.map((i: Json) => i.name)).toEqual(['Phở bò', 'Trà đá'])
  })

  it('từ chối giỏ rỗng, số lượng sai và món không tồn tại', async () => {
    expect((await order([])).status).toBe(400)
    expect((await order([{ id: pho, qty: 0 }])).status).toBe(400)
    expect((await order([{ id: pho, qty: 100 }])).status).toBe(400)
    expect((await order([{ id: 'khong-co', qty: 1 }])).status).toBe(409)
    expect((await staff('/staff/board')).json.tables[0].openedAt).toBeNull()
  })

  it('gửi order, phục vụ thấy đúng bàn, đúng món, đúng tiền', async () => {
    expect((await order([{ id: pho, qty: 2 }, { id: tra, qty: 1 }, { id: tra, qty: 2 }], 'Không hành')).status).toBe(200)
    const table = (await staff('/staff/board')).json.tables[0]
    expect(table).toMatchObject({ name: 'Bàn 1', pending: 1, total: 125000 })
    expect(table.orders[0]).toMatchObject({ note: 'Không hành', status: 'new' })
    expect(table.orders[0].items).toEqual([
      { name: 'Phở bò', price: 55000, qty: 2 },
      { name: 'Trà đá', price: 5000, qty: 3 },
    ])
  })

  it('đổi giá hoặc xóa món không làm đổi order đã gửi', async () => {
    expect((await admin(`/admin/items/${pho}`, 'PUT', { categoryId: catId, name: 'Phở bò đặc biệt', price: 70000 })).status).toBe(200)
    expect((await admin(`/admin/items/${tra}`, 'DELETE')).status).toBe(200)
    const menu = (await guest(`/public/menu?t=${token}`)).json
    expect(menu.items.map((i: Json) => [i.name, i.price])).toEqual([['Phở bò đặc biệt', 70000]])
    const mine = (await guest(`/public/orders?t=${token}`)).json
    expect(mine.total).toBe(125000)
    expect(mine.orders[0].items[0]).toEqual({ name: 'Phở bò', price: 55000, qty: 2 })
  })

  it('món báo hết thì không order được', async () => {
    await admin(`/admin/items/${pho}/available`, 'POST', { available: false })
    const res = await order([{ id: pho, qty: 1 }])
    expect(res.status).toBe(409)
    expect(res.json.error).toContain('vừa hết')
    await admin(`/admin/items/${pho}/available`, 'POST', { available: true })
  })

  it('gọi thêm món được cộng vào cùng lượt khách', async () => {
    expect((await order([{ id: pho, qty: 1 }])).status).toBe(200)
    const table = (await staff('/staff/board')).json.tables[0]
    expect(table).toMatchObject({ pending: 2, total: 195000 })
    expect(table.orders).toHaveLength(2)
  })
})

describe('phục vụ', () => {
  it('đánh dấu đã mang ra, khách thấy trạng thái', async () => {
    const first = (await staff('/staff/board')).json.tables[0].orders[0].id
    expect((await staff(`/staff/orders/${first}/served`, 'POST')).status).toBe(200)
    expect((await staff('/staff/orders/khong-co/served', 'POST')).status).toBe(404)
    const mine = (await guest(`/public/orders?t=${token}`)).json
    expect(mine.orders.map((o: Json) => o.status)).toEqual(['served', 'new'])
    expect((await staff('/staff/board')).json.tables[0].pending).toBe(1)
  })

  it('không xóa được bàn đang có khách', async () => {
    expect((await admin(`/admin/tables/${tableId}`, 'DELETE')).status).toBe(409)
  })

  it('đóng bàn thì lượt khách sau bắt đầu từ đầu', async () => {
    expect((await staff(`/staff/tables/${tableId}/close`, 'POST')).status).toBe(200)
    expect((await guest(`/public/orders?t=${token}`)).json).toEqual({ orders: [], total: 0 })
    expect((await staff('/staff/board')).json.tables[0]).toMatchObject({ openedAt: null, total: 0, orders: [] })

    expect((await order([{ id: pho, qty: 1 }])).status).toBe(200)
    expect((await guest(`/public/orders?t=${token}`)).json.total).toBe(70000)
    await staff(`/staff/tables/${tableId}/close`, 'POST')
  })
})

describe('quản lý', () => {
  it('không xóa được danh mục còn món', async () => {
    expect((await admin(`/admin/categories/${catId}`, 'DELETE')).status).toBe(409)
  })

  it('ảnh món: nhận JPG, từ chối định dạng khác và ảnh quá lớn', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
    expect((await admin(`/admin/items/${pho}/image`, 'PUT', bytes, { 'Content-Type': 'image/gif' })).status).toBe(400)
    const big = new Uint8Array(600 * 1024 + 1)
    expect((await admin(`/admin/items/${pho}/image`, 'PUT', big, { 'Content-Type': 'image/jpeg' })).status).toBe(413)
    expect((await admin(`/admin/items/${pho}/image`, 'PUT', bytes, { 'Content-Type': 'image/jpeg' })).status).toBe(200)

    const url = (await guest(`/public/menu?t=${token}`)).json.items[0].image as string
    const img = await app.request(ORIGIN + url, {}, env)
    expect(img.headers.get('Content-Type')).toBe('image/jpeg')
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(bytes)
  })

  it('đổi mã QR thì mã cũ hết hiệu lực', async () => {
    expect((await admin(`/admin/tables/${tableId}/rotate`, 'POST')).status).toBe(200)
    expect((await guest(`/public/menu?t=${token}`)).status).toBe(404)
    const fresh = (await admin('/admin/data')).json.tables[0].token
    expect(fresh).not.toBe(token)
    expect((await guest(`/public/menu?t=${fresh}`)).status).toBe(200)
  })

  it('đổi PIN thì phục vụ phải đăng nhập lại', async () => {
    expect((await admin('/admin/settings', 'PUT', { pin: '5678' })).status).toBe(200)
    expect((await staff('/staff/board')).status).toBe(401)
    expect((await staff('/login', 'POST', { role: 'staff', secret: '1234' })).status).toBe(401)
    expect((await staff('/login', 'POST', { role: 'staff', secret: '5678' })).status).toBe(200)
  })

  it('khóa đăng nhập sau 8 lần sai', async () => {
    const anon = client()
    for (let i = 0; i < 8; i++) expect((await anon('/login', 'POST', { role: 'admin', secret: 'sai-mat-khau' })).status).toBe(401)
    expect((await anon('/login', 'POST', { role: 'admin', secret: 'matkhau123' })).status).toBe(429)
  })
})
