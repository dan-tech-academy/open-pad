import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { SCHEMA, SCHEMA_VERSION } from './schema'

type Role = 'admin' | 'staff'
type App = { Bindings: Env; Variables: { role: Role } }
type Ctx = Context<App>

const COOKIE = 'op_session'
const SESSION_MS = 30 * 24 * 3600 * 1000
const MAX_FAILS = 8
const LOCK_MS = 5 * 60 * 1000
const MAX_IMAGE_BYTES = 600 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const app = new Hono<App>()

const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string): never => {
  throw new HTTPException(status, { message })
}

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  console.error(JSON.stringify({ message: 'unhandled error', error: String(err), path: c.req.path }))
  return c.json({ error: 'Lỗi máy chủ' }, 500)
})

// ---------- helpers ----------

let schemaReady = false
async function ensureSchema(db: D1Database) {
  if (schemaReady) return
  let version: string | null = null
  try {
    version = await db.prepare(`SELECT value FROM settings WHERE key = 'schema'`).first<string>('value')
  } catch {
    // settings table does not exist yet
  }
  if (version !== SCHEMA_VERSION) {
    await db.batch([
      ...SCHEMA.map((s) => db.prepare(s)),
      db.prepare(`INSERT INTO settings (key, value) VALUES ('schema', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1`).bind(SCHEMA_VERSION),
    ])
  }
  schemaReady = true
}

const getSetting = (db: D1Database, key: string) =>
  db.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first<string>('value')
const setSetting = (db: D1Database, key: string, value: string) =>
  db.prepare(`INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(key, value)

const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))].map((b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string) => new Uint8Array((hex.match(/../g) ?? []).map((h) => parseInt(h, 16)))
const randomToken = (bytes = 24) => toHex(crypto.getRandomValues(new Uint8Array(bytes)))

async function pbkdf2(secret: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256)
}
async function hashSecret(secret: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `${toHex(salt)}:${toHex(await pbkdf2(secret, salt))}`
}
async function verifySecret(secret: string, stored: string | null) {
  if (!stored) return false
  const [salt, hash] = stored.split(':')
  const expected = fromHex(hash)
  const actual = new Uint8Array(await pbkdf2(secret, fromHex(salt)))
  return actual.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(actual, expected)
}

async function readJson(c: Ctx): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Dữ liệu không hợp lệ')
  return body as Record<string, unknown>
}
function str(v: unknown, label: string, max: number, required = true): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (required && !s) fail(400, `Thiếu ${label}`)
  if (s.length > max) fail(400, `${label} quá dài (tối đa ${max} ký tự)`)
  return s
}
function int(v: unknown, label: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) fail(400, `${label} không hợp lệ`)
  return v as number
}

async function startSession(c: Ctx, role: Role) {
  const token = randomToken(32)
  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM sessions WHERE expires_at < ?`).bind(now),
    c.env.DB.prepare(`INSERT INTO sessions (token, role, expires_at) VALUES (?, ?, ?)`).bind(token, role, now + SESSION_MS),
  ])
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    path: '/',
    maxAge: SESSION_MS / 1000,
  })
}
async function currentRole(c: Ctx): Promise<Role | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  const role = await c.env.DB.prepare(`SELECT role FROM sessions WHERE token = ? AND expires_at > ?`)
    .bind(token, Date.now())
    .first<Role>('role')
  return role ?? null
}

// ---------- middleware ----------

app.use('/api/*', async (c, next) => {
  await ensureSchema(c.env.DB)
  // Cookie-authenticated writes must come from our own pages.
  if (c.req.method !== 'GET') {
    const origin = c.req.header('Origin')
    if (origin && new URL(origin).host !== new URL(c.req.url).host) fail(403, 'Yêu cầu không hợp lệ')
  }
  await next()
  if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store')
})

const requireRole = (...roles: Role[]) => async (c: Ctx, next: () => Promise<void>) => {
  const role = await currentRole(c)
  if (!role) fail(401, 'Chưa đăng nhập')
  if (!roles.includes(role as Role)) fail(403, 'Không có quyền')
  c.set('role', role as Role)
  await next()
}
app.use('/api/staff/*', requireRole('admin', 'staff'))
app.use('/api/admin/*', requireRole('admin'))

// ---------- auth ----------

app.get('/api/state', async (c) => {
  const db = c.env.DB
  const [hasAdmin, shopName, role] = await Promise.all([getSetting(db, 'admin_hash'), getSetting(db, 'shop_name'), currentRole(c)])
  return c.json({ setup: !!hasAdmin, shopName: shopName ?? 'Open Pad', role })
})

function validPassword(v: unknown) {
  const s = typeof v === 'string' ? v : ''
  if (s.length < 8 || s.length > 100) fail(400, 'Mật khẩu cần từ 8 ký tự')
  return s
}
function validPin(v: unknown) {
  const s = typeof v === 'string' ? v : ''
  if (!/^\d{4,8}$/.test(s)) fail(400, 'Mã PIN gồm 4 đến 8 chữ số')
  return s
}

app.post('/api/setup', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const shopName = str(body.shopName, 'tên quán', 60)
  const password = validPassword(body.password)
  const pin = validPin(body.pin)
  const [adminHash, pinHash] = await Promise.all([hashSecret(password), hashSecret(pin)])
  // INSERT without upsert: only the first setup request can win.
  const res = await db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('admin_hash', ?)`).bind(adminHash).run()
  if (!res.meta.changes) fail(409, 'Quán đã được thiết lập')
  await db.batch([setSetting(db, 'pin_hash', pinHash), setSetting(db, 'shop_name', shopName)])
  await startSession(c, 'admin')
  return c.json({ ok: true })
})

app.post('/api/login', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const role: Role = body.role === 'admin' ? 'admin' : 'staff'
  const secret = str(body.secret, role === 'admin' ? 'mật khẩu' : 'mã PIN', 100)
  const now = Date.now()
  const attempt = await db.prepare(`SELECT fails, locked_until FROM login_attempts WHERE role = ?`).bind(role).first<{ fails: number; locked_until: number }>()
  if (attempt && attempt.locked_until > now) fail(429, 'Sai quá nhiều lần. Thử lại sau 5 phút.')
  const ok = await verifySecret(secret, await getSetting(db, role === 'admin' ? 'admin_hash' : 'pin_hash'))
  if (!ok) {
    const fails = (attempt?.fails ?? 0) + 1
    const locked = fails >= MAX_FAILS
    await db.prepare(`INSERT INTO login_attempts (role, fails, locked_until) VALUES (?1, ?2, ?3)
      ON CONFLICT(role) DO UPDATE SET fails = ?2, locked_until = ?3`).bind(role, locked ? 0 : fails, locked ? now + LOCK_MS : 0).run()
    fail(401, role === 'admin' ? 'Sai mật khẩu' : 'Sai mã PIN')
  }
  if (attempt) await db.prepare(`DELETE FROM login_attempts WHERE role = ?`).bind(role).run()
  await startSession(c, role)
  return c.json({ ok: true, role })
})

app.post('/api/logout', async (c) => {
  const token = getCookie(c, COOKIE)
  if (token) await c.env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run()
  deleteCookie(c, COOKIE, { path: '/' })
  return c.json({ ok: true })
})

// ---------- menu (shared) ----------

type CategoryRow = { id: string; name: string; sort: number }
type ItemRow = { id: string; category_id: string; name: string; price: number; description: string; available: number; image_version: number }

async function loadMenu(db: D1Database) {
  const [cats, items] = await db.batch<CategoryRow | ItemRow>([
    db.prepare(`SELECT id, name, sort FROM categories ORDER BY sort, name`),
    db.prepare(`SELECT id, category_id, name, price, description, available, image_version FROM items ORDER BY created_at`),
  ])
  return {
    categories: (cats.results as CategoryRow[]).map((r) => ({ id: r.id, name: r.name })),
    items: (items.results as ItemRow[]).map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      name: r.name,
      price: r.price,
      description: r.description,
      available: !!r.available,
      image: r.image_version ? `/api/img/${r.id}?v=${r.image_version}` : null,
    })),
  }
}

app.get('/api/img/:id', async (c) => {
  const row = await c.env.DB.prepare(`SELECT image, image_type FROM items WHERE id = ? AND image IS NOT NULL`)
    .bind(c.req.param('id'))
    .first<{ image: ArrayBuffer | number[]; image_type: string }>()
  if (!row) return c.notFound()
  const bytes = row.image instanceof ArrayBuffer ? row.image : new Uint8Array(row.image)
  return new Response(bytes, {
    headers: { 'Content-Type': row.image_type, 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
})

// ---------- guest ----------

type TableRow = { id: string; name: string; token: string; sort: number }
type OrderRow = { id: string; visit_id: string; note: string; status: string; created_at: number }
type OrderItemRow = { order_id: string; name: string; price: number; qty: number }

async function tableByToken(db: D1Database, token: string | undefined) {
  const table = token ? await db.prepare(`SELECT id, name, token, sort FROM tables WHERE token = ?`).bind(token).first<TableRow>() : null
  if (!table) fail(404, 'Mã QR không hợp lệ. Vui lòng báo nhân viên.')
  return table as TableRow
}

async function ordersForVisits(db: D1Database, visitIds: string[]) {
  if (!visitIds.length) return []
  const marks = visitIds.map(() => '?').join(',')
  const [orders, lines] = await db.batch<OrderRow | OrderItemRow>([
    db.prepare(`SELECT id, visit_id, note, status, created_at FROM orders WHERE visit_id IN (${marks}) ORDER BY created_at`).bind(...visitIds),
    db.prepare(`SELECT oi.order_id, oi.name, oi.price, oi.qty FROM order_items oi
      JOIN orders o ON o.id = oi.order_id WHERE o.visit_id IN (${marks}) ORDER BY oi.rowid`).bind(...visitIds),
  ])
  return (orders.results as OrderRow[]).map((o) => {
    const items = (lines.results as OrderItemRow[]).filter((l) => l.order_id === o.id).map((l) => ({ name: l.name, price: l.price, qty: l.qty }))
    return {
      id: o.id,
      visitId: o.visit_id,
      note: o.note,
      status: o.status as 'new' | 'served',
      createdAt: o.created_at,
      items,
      total: items.reduce((s, l) => s + l.price * l.qty, 0),
    }
  })
}

const openVisitId = (db: D1Database, tableId: string) =>
  db.prepare(`SELECT id FROM visits WHERE table_id = ? AND closed_at IS NULL`).bind(tableId).first<string>('id')

app.get('/api/public/menu', async (c) => {
  const db = c.env.DB
  const table = await tableByToken(db, c.req.query('t'))
  const [menu, shopName] = await Promise.all([loadMenu(db), getSetting(db, 'shop_name')])
  return c.json({ shopName: shopName ?? 'Open Pad', tableName: table.name, ...menu })
})

app.get('/api/public/orders', async (c) => {
  const db = c.env.DB
  const table = await tableByToken(db, c.req.query('t'))
  const visitId = await openVisitId(db, table.id)
  const orders = visitId ? await ordersForVisits(db, [visitId]) : []
  return c.json({ orders, total: orders.reduce((s, o) => s + o.total, 0) })
})

app.post('/api/public/orders', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const table = await tableByToken(db, typeof body.t === 'string' ? body.t : undefined)
  const note = str(body.note, 'ghi chú', 200, false)
  const lines = Array.isArray(body.items) ? body.items : []
  if (!lines.length || lines.length > 50) fail(400, 'Chưa chọn món')

  const wanted = new Map<string, number>()
  for (const l of lines as Array<Record<string, unknown>>) {
    const id = str(l?.id, 'món', 64)
    wanted.set(id, (wanted.get(id) ?? 0) + int(l?.qty, 'Số lượng', 1, 99))
  }
  const ids = [...wanted.keys()]
  const found = await db.prepare(`SELECT id, name, price, available FROM items WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .all<{ id: string; name: string; price: number; available: number }>()
  const byId = new Map(found.results.map((r) => [r.id, r]))
  for (const id of ids) {
    const item = byId.get(id)
    if (!item) fail(409, 'Menu vừa thay đổi. Vui lòng tải lại trang.')
    if (!item!.available) fail(409, `Món "${item!.name}" vừa hết. Vui lòng bỏ món này khỏi giỏ.`)
  }

  const now = Date.now()
  await db.prepare(`INSERT OR IGNORE INTO visits (id, table_id, opened_at) VALUES (?, ?, ?)`).bind(crypto.randomUUID(), table.id, now).run()
  const visitId = await openVisitId(db, table.id)
  if (!visitId) fail(409, 'Bàn vừa được đóng. Vui lòng gửi lại.')
  const orderId = crypto.randomUUID()
  await db.batch([
    db.prepare(`INSERT INTO orders (id, visit_id, note, status, created_at) VALUES (?, ?, ?, 'new', ?)`).bind(orderId, visitId, note, now),
    ...ids.map((id) => {
      const item = byId.get(id)!
      return db.prepare(`INSERT INTO order_items (id, order_id, item_id, name, price, qty) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(crypto.randomUUID(), orderId, id, item.name, item.price, wanted.get(id)!)
    }),
  ])
  return c.json({ ok: true, orderId })
})

// ---------- staff ----------

app.get('/api/staff/board', async (c) => {
  const db = c.env.DB
  const [tables, visits] = await db.batch<TableRow | { id: string; table_id: string; opened_at: number }>([
    db.prepare(`SELECT id, name, token, sort FROM tables ORDER BY sort, name`),
    db.prepare(`SELECT id, table_id, opened_at FROM visits WHERE closed_at IS NULL`),
  ])
  const open = visits.results as Array<{ id: string; table_id: string; opened_at: number }>
  const orders = await ordersForVisits(db, open.map((v) => v.id))
  return c.json({
    tables: (tables.results as TableRow[]).map((t) => {
      const visit = open.find((v) => v.table_id === t.id)
      const mine = visit ? orders.filter((o) => o.visitId === visit.id) : []
      return {
        id: t.id,
        name: t.name,
        openedAt: visit?.opened_at ?? null,
        orders: mine,
        total: mine.reduce((s, o) => s + o.total, 0),
        pending: mine.filter((o) => o.status === 'new').length,
      }
    }),
  })
})

app.post('/api/staff/orders/:id/served', async (c) => {
  const res = await c.env.DB.prepare(`UPDATE orders SET status = 'served' WHERE id = ?`).bind(c.req.param('id')).run()
  if (!res.meta.changes) fail(404, 'Không tìm thấy order')
  return c.json({ ok: true })
})

app.post('/api/staff/tables/:id/close', async (c) => {
  await c.env.DB.prepare(`UPDATE visits SET closed_at = ? WHERE table_id = ? AND closed_at IS NULL`).bind(Date.now(), c.req.param('id')).run()
  return c.json({ ok: true })
})

// ---------- admin ----------

app.get('/api/admin/data', async (c) => {
  const db = c.env.DB
  const [menu, tables] = await Promise.all([
    loadMenu(db),
    db.prepare(`SELECT id, name, token, sort FROM tables ORDER BY sort, name`).all<TableRow>(),
  ])
  return c.json({ ...menu, tables: tables.results.map((t) => ({ id: t.id, name: t.name, token: t.token })) })
})

const nextSort = async (db: D1Database, table: 'categories' | 'tables') =>
  ((await db.prepare(`SELECT MAX(sort) AS m FROM ${table}`).first<number>('m')) ?? 0) + 1

app.post('/api/admin/categories', async (c) => {
  const db = c.env.DB
  const name = str((await readJson(c)).name, 'tên danh mục', 60)
  const id = crypto.randomUUID()
  await db.prepare(`INSERT INTO categories (id, name, sort) VALUES (?, ?, ?)`).bind(id, name, await nextSort(db, 'categories')).run()
  return c.json({ id })
})
app.put('/api/admin/categories/:id', async (c) => {
  const name = str((await readJson(c)).name, 'tên danh mục', 60)
  await c.env.DB.prepare(`UPDATE categories SET name = ? WHERE id = ?`).bind(name, c.req.param('id')).run()
  return c.json({ ok: true })
})
app.delete('/api/admin/categories/:id', async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  const used = await db.prepare(`SELECT COUNT(*) AS n FROM items WHERE category_id = ?`).bind(id).first<number>('n')
  if (used) fail(409, 'Danh mục còn món. Hãy xóa hoặc chuyển món trước.')
  await db.prepare(`DELETE FROM categories WHERE id = ?`).bind(id).run()
  return c.json({ ok: true })
})
app.post('/api/admin/categories/order', async (c) => {
  const db = c.env.DB
  const ids = (await readJson(c)).ids
  if (!Array.isArray(ids) || ids.length > 500 || ids.some((i) => typeof i !== 'string')) fail(400, 'Dữ liệu không hợp lệ')
  const list = ids as string[]
  if (list.length) await db.batch(list.map((id, i) => db.prepare(`UPDATE categories SET sort = ? WHERE id = ?`).bind(i + 1, id)))
  return c.json({ ok: true })
})

async function itemFields(c: Ctx) {
  const body = await readJson(c)
  const categoryId = str(body.categoryId, 'danh mục', 64)
  const exists = await c.env.DB.prepare(`SELECT 1 AS x FROM categories WHERE id = ?`).bind(categoryId).first()
  if (!exists) fail(400, 'Danh mục không tồn tại')
  return {
    categoryId,
    name: str(body.name, 'tên món', 80),
    price: int(body.price, 'Giá', 0, 1_000_000_000),
    description: str(body.description, 'mô tả', 300, false),
    available: body.available === false ? 0 : 1,
  }
}
app.post('/api/admin/items', async (c) => {
  const f = await itemFields(c)
  const id = crypto.randomUUID()
  await c.env.DB.prepare(`INSERT INTO items (id, category_id, name, price, description, available, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, f.categoryId, f.name, f.price, f.description, f.available, Date.now())
    .run()
  return c.json({ id })
})
app.put('/api/admin/items/:id', async (c) => {
  const f = await itemFields(c)
  await c.env.DB.prepare(`UPDATE items SET category_id = ?, name = ?, price = ?, description = ?, available = ? WHERE id = ?`)
    .bind(f.categoryId, f.name, f.price, f.description, f.available, c.req.param('id'))
    .run()
  return c.json({ ok: true })
})
app.post('/api/admin/items/:id/available', async (c) => {
  const available = (await readJson(c)).available === false ? 0 : 1
  await c.env.DB.prepare(`UPDATE items SET available = ? WHERE id = ?`).bind(available, c.req.param('id')).run()
  return c.json({ ok: true })
})
app.delete('/api/admin/items/:id', async (c) => {
  await c.env.DB.prepare(`DELETE FROM items WHERE id = ?`).bind(c.req.param('id')).run()
  return c.json({ ok: true })
})
app.put('/api/admin/items/:id/image', async (c) => {
  const type = (c.req.header('Content-Type') ?? '').split(';')[0].trim()
  if (!IMAGE_TYPES.includes(type)) fail(400, 'Chỉ nhận ảnh JPG, PNG hoặc WebP')
  if (Number(c.req.header('Content-Length') ?? 0) > MAX_IMAGE_BYTES) fail(413, 'Ảnh quá lớn')
  const bytes = await c.req.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) fail(413, 'Ảnh quá lớn')
  const res = await c.env.DB.prepare(`UPDATE items SET image = ?, image_type = ?, image_version = ? WHERE id = ?`)
    .bind(bytes, type, Date.now(), c.req.param('id'))
    .run()
  if (!res.meta.changes) fail(404, 'Không tìm thấy món')
  return c.json({ ok: true })
})
app.delete('/api/admin/items/:id/image', async (c) => {
  await c.env.DB.prepare(`UPDATE items SET image = NULL, image_type = NULL, image_version = 0 WHERE id = ?`).bind(c.req.param('id')).run()
  return c.json({ ok: true })
})

app.post('/api/admin/tables', async (c) => {
  const db = c.env.DB
  const name = str((await readJson(c)).name, 'tên bàn', 40)
  const id = crypto.randomUUID()
  await db.prepare(`INSERT INTO tables (id, name, token, sort) VALUES (?, ?, ?, ?)`).bind(id, name, randomToken(9), await nextSort(db, 'tables')).run()
  return c.json({ id })
})
app.put('/api/admin/tables/:id', async (c) => {
  const name = str((await readJson(c)).name, 'tên bàn', 40)
  await c.env.DB.prepare(`UPDATE tables SET name = ? WHERE id = ?`).bind(name, c.req.param('id')).run()
  return c.json({ ok: true })
})
app.post('/api/admin/tables/:id/rotate', async (c) => {
  await c.env.DB.prepare(`UPDATE tables SET token = ? WHERE id = ?`).bind(randomToken(9), c.req.param('id')).run()
  return c.json({ ok: true })
})
app.delete('/api/admin/tables/:id', async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  if (await openVisitId(db, id)) fail(409, 'Bàn đang có khách. Hãy đóng bàn trước.')
  await db.prepare(`DELETE FROM tables WHERE id = ?`).bind(id).run()
  return c.json({ ok: true })
})

app.put('/api/admin/settings', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const stmts: D1PreparedStatement[] = []
  if (body.shopName !== undefined) stmts.push(setSetting(db, 'shop_name', str(body.shopName, 'tên quán', 60)))
  if (body.pin !== undefined) {
    stmts.push(setSetting(db, 'pin_hash', await hashSecret(validPin(body.pin))))
    stmts.push(db.prepare(`DELETE FROM sessions WHERE role = 'staff'`))
  }
  if (body.password !== undefined) {
    const ok = await verifySecret(str(body.currentPassword, 'mật khẩu hiện tại', 100), await getSetting(db, 'admin_hash'))
    if (!ok) fail(403, 'Mật khẩu hiện tại không đúng')
    stmts.push(setSetting(db, 'admin_hash', await hashSecret(validPassword(body.password))))
    stmts.push(db.prepare(`DELETE FROM sessions WHERE role = 'admin' AND token != ?`).bind(getCookie(c, COOKIE) ?? ''))
  }
  if (stmts.length) await db.batch(stmts)
  return c.json({ ok: true })
})

app.all('/api/*', (c) => c.json({ error: 'Không tìm thấy' }, 404))

export default app satisfies ExportedHandler<Env>
