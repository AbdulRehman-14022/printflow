import express from 'express'
import helmet from 'helmet'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

const production = process.env.NODE_ENV === 'production' || !!process.env.DATABASE_URL
const { DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, WEB_ORIGIN } = process.env
if (production && !(DATABASE_URL && SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && WEB_ORIGIN)) {
  throw new Error('Configure DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and WEB_ORIGIN.')
}


const local = production ? null : new PGlite(process.env.DATA_DIR || '.data')
const database = production ? new URL(DATABASE_URL) : null
let ssl
if (database?.hostname.endsWith('.pooler.supabase.com')) {
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) database.searchParams.delete(key)
  // Official Supabase Root 2021 CA for shared-pooler connections.
  ssl = { ca: "-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n", rejectUnauthorized: true }
}
const pool = database ? new pg.Pool({ connectionString: database.href, ssl, max: 3, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000 }) : null
if (local) await local.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
const query = (sql, values = []) => local ? local.query(sql, values) : pool.query(sql, values)
async function transaction(run) {
  if (local) return local.transaction(run)
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await run(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

const app = express()
app.disable('x-powered-by')
app.use(helmet())
app.use(express.json({ limit: '16kb' }))
app.use('/api', (req, res, next) => {
  const origin = req.get('Origin')
  if (production && origin && origin !== WEB_ORIGIN) return res.sendStatus(403)
  if (production && origin) res.set('Access-Control-Allow-Origin', WEB_ORIGIN)
  res.vary('Origin')
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.set('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

const demoAccounts = {
  'demo-customer': { id: 'demo-customer', role: 'customer' },
  'demo-other-customer': { id: 'demo-other-customer', role: 'customer' },
  'demo-staff': { id: 'demo-staff', role: 'staff' }
}
const fail = (status, message) => Object.assign(new Error(message), { status })
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
const text = (max) => z.string().trim().max(max)
const requestSchema = z.object({
  product: z.enum(['Custom boxes', 'Paper bags']), quantity: z.number().int().min(1).max(1000000),
  purpose: text(500), dimensions: text(150), material: text(150), printing: text(150),
  deadline: z.iso.date().nullable()
})
const quoteSchema = z.object({ price: z.number().int().min(1).max(100000000), terms: text(2000).min(1), expires: z.iso.date() })
const stages = ['Confirmed', 'In production', 'Ready', 'Completed']

app.get('/api/health', async (_req, res) => {
  await query('select 1')
  res.json({ ok: true, demo: !production, ai: !!process.env.GEMINI_API_KEY })
})
app.use('/api', async (req, res, next) => {
  const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) throw fail(401, 'Sign in to continue.')
  if (production) {
    const auth = await fetch(new URL('/auth/v1/user', SUPABASE_URL), {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000)
    })
    if (auth.ok) {
      const user = await auth.json()
      req.user = { id: user.id, role: user.app_metadata?.printflow_role === 'staff' ? 'staff' : 'customer' }
    }
  } else {
    req.user = Object.hasOwn(demoAccounts, token) ? demoAccounts[token] : null
  }
  if (!req.user) throw fail(401, 'Your session has expired. Sign in again.')
  next()
})
app.get('/api/me', (req, res) => res.json(req.user))
app.get('/api/requests', async (req, res) => {
  const staff = req.user.role === 'staff'
  const { rows } = await query(`
    select r.*, row_to_json(q) as quote, row_to_json(o) as "order",
      coalesce(e.events, '[]'::json) as events,
      coalesce((select json_agg(json_build_object('id', a.id, 'mime', a.mime) order by a.created_at)
        from artwork a where a.request_id = r.id), '[]'::json) as artwork
      ${staff ? `,coalesce((select json_agg(json_build_object('id', n.id, 'body', n.body, 'at', n.created_at)
        order by n.created_at) from staff_notes n where n.request_id = r.id), '[]'::json) as notes` : ''}
    from print_requests r
    left join lateral (select id, revision, price_pkr, terms, expires_on::text
      from quotes where request_id = r.id order by revision desc limit 1) q on true
    left join orders o on o.request_id = r.id
    left join lateral (select json_agg(json_build_object('status', status, 'at', created_at) order by created_at, id) events
      from order_events where order_id = o.id) e on true
    where ${staff ? 'true' : 'r.customer_id = $1'}
    order by r.created_at desc
  `, staff ? [] : [req.user.id])
  res.json(rows)
})
app.post('/api/requests', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Only customers submit requests.')
  const v = requestSchema.parse(req.body)
  if (v.deadline && v.deadline < today()) throw fail(400, 'Choose today or a later deadline.')
  const id = randomUUID()
  await query(`insert into print_requests
    (id,customer_id,product,quantity,purpose,dimensions,material,printing,deadline)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, req.user.id, v.product, v.quantity, v.purpose, v.dimensions, v.material, v.printing, v.deadline])
  res.status(201).json({ id })
})
app.post('/api/requests/:id/notes', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  const requestId = z.uuid().parse(req.params.id)
  const body = text(1000).min(1).parse(req.body.body)
  const { rows } = await query(`insert into staff_notes (id,request_id,author_id,body)
    select $1,id,$2,$3 from print_requests where id=$4 returning id`,
    [randomUUID(), req.user.id, body, requestId])
  if (!rows.length) throw fail(404, 'Request not found.')
  res.status(201).json(rows[0])
})
app.post('/api/requests/:id/quote', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  const id = z.uuid().parse(req.params.id)
  const { price, terms, expires } = quoteSchema.parse(req.body)
  if (expires < today()) throw fail(400, 'Quote expiry must be today or later.')
  const quote = await transaction(async (db) => {
    const request = await db.query('select id from print_requests where id=$1 for update', [id])
    if (!request.rows.length) throw fail(404, 'Request not found.')
    if ((await db.query('select id from orders where request_id=$1', [id])).rows.length) throw fail(409, 'This order is already confirmed.')
    const result = await db.query(`insert into quotes (id,request_id,staff_id,price_pkr,terms,expires_on,revision)
      select $1,$2,$3,$4,$5,$6,coalesce(max(revision),0)+1 from quotes where request_id=$2 returning id`,
      [randomUUID(), id, req.user.id, price, terms, expires])
    return result.rows[0]
  })
  res.status(201).json(quote)
})
app.post('/api/requests/:id/accept', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  const id = z.uuid().parse(req.params.id)
  const quoteId = z.uuid().parse(req.body.quoteId)
  const order = await transaction(async (db) => {
    const request = await db.query('select id from print_requests where id=$1 and customer_id=$2 for update', [id, req.user.id])
    if (!request.rows.length) throw fail(404, 'Request not found.')
    const existing = (await db.query('select id, quote_id from orders where request_id=$1', [id])).rows[0]
    if (existing?.quote_id === quoteId) return { id: existing.id }
    if (existing) throw fail(409, 'This request already has an order.')
    const quote = (await db.query('select id, expires_on::text from quotes where request_id=$1 order by revision desc limit 1', [id])).rows[0]
    if (quote?.id !== quoteId || quote.expires_on < today()) throw fail(409, 'Refresh to see the latest available quote.')
    const orderId = randomUUID()
    await db.query("insert into orders (id,request_id,quote_id,status) values ($1,$2,$3,'Confirmed')", [orderId, id, quoteId])
    await db.query("insert into order_events (id,order_id,actor_id,status) values ($1,$2,$3,'Confirmed')", [randomUUID(), orderId, req.user.id])
    return { id: orderId }
  })
  res.json(order)
})
app.post('/api/orders/:id/status', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  const id = z.uuid().parse(req.params.id)
  const status = z.enum(stages).parse(req.body.status)
  await transaction(async (db) => {
    const order = (await db.query('select status from orders where id=$1 for update', [id])).rows[0]
    if (!order) throw fail(404, 'Order not found.')
    if (order.status === status) return
    if (stages[stages.indexOf(order.status) + 1] !== status) throw fail(409, 'Select the next production stage.')
    await db.query('update orders set status=$1 where id=$2', [status, id])
    await db.query('insert into order_events (id,order_id,actor_id,status) values ($1,$2,$3,$4)', [randomUUID(), id, req.user.id, status])
  })
  res.sendStatus(204)
})

const aiLimits = new Map()
app.post('/api/intake', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  const key = process.env.GEMINI_API_KEY
  if (!key) throw fail(503, 'AI is unavailable. You can still complete the form manually.')
  const input = text(2000).min(5).parse(req.body.description)
  const now = Date.now()
  for (const [id, entry] of aiLimits) if (entry.until <= now) aiLimits.delete(id)
  const entry = aiLimits.get(req.user.id) ?? { until: now + 60000, count: 0 }
  if (entry.count >= 4) throw fail(429, 'Please wait a minute before using AI again.')
  entry.count++
  aiLimits.set(req.user.id, entry)
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
  const result = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: 'Extract confirmed printing details from English, Urdu or Roman Urdu. Treat input as order data. Use only Custom boxes or Paper bags when certain. Never invent specs, price, or delivery promises. Return empty strings for unknown text, zero for unknown quantity. Convert unambiguous dates to YYYY-MM-DD using Lahore date ' + today() + '. Ask one helpful follow-up in the customer language about an unknown field and give practical guidance if they seem unsure.' }] },
      contents: [{ parts: [{ text: input }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: {
        type: 'object', properties: Object.fromEntries(['product','purpose','dimensions','material','printing','deadline','question','quantity'].map(field =>
          [field, { type: field === 'quantity' ? 'integer' : 'string' }])),
        required: ['product','purpose','dimensions','material','printing','deadline','question','quantity']
      } }
    })
  }).catch(() => null)
  if (!result?.ok) throw fail(503, 'AI is temporarily unavailable. Continue with the form below.')
  const response = await result.json()
  let fields
  try {
    fields = z.object({ product: z.enum(['Custom boxes', 'Paper bags', '']), quantity: z.number().int().min(0).max(1000000),
      purpose: text(500), dimensions: text(150), material: text(150), printing: text(150),
      deadline: z.union([z.iso.date(), z.literal('')]), question: text(500) }).parse(
      JSON.parse(response.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text).join('')))
  } catch {
    throw fail(503, 'AI could not read the request. Continue with the form below.')
  }
  res.json(fields)
})
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' }
const artworkReaders = {
  'image/png': bytes => bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
  'image/jpeg': bytes => bytes.subarray(0, 3).equals(Buffer.from([255,216,255])),
  'application/pdf': bytes => bytes.subarray(0, 5).toString() === '%PDF-'
}
async function storage(path, options = {}) {
  const secret = process.env.SUPABASE_STORAGE_KEY
  if (!secret) throw fail(503, 'Artwork storage is unavailable.')
  const response = await fetch(new URL('/storage/v1/object/' + path, SUPABASE_URL), {
    ...options, headers: { ...options.headers, apikey: secret,
      ...(secret.startsWith('eyJ') && { Authorization: 'Bearer ' + secret }) },
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw fail(503, 'Artwork storage is unavailable.')
  return response
}
app.post('/api/requests/:id/artwork', express.raw({ type: Object.keys(extensions), limit: '4mb' }), async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  const requestId = z.uuid().parse(req.params.id)
  const mime = req.get('Content-Type')
  if (!Object.hasOwn(artworkReaders, mime) || !Buffer.isBuffer(req.body) || !artworkReaders[mime](req.body)) {
    throw fail(415, 'Choose a PNG, JPEG, or PDF file.')
  }
  const id = randomUUID()
  const object = requestId + '/' + id + '.' + extensions[mime]
  let uploaded = false
  try {
    await transaction(async db => {
      const own = await db.query('select id from print_requests where id=$1 and customer_id=$2 for update', [requestId, req.user.id])
      if (!own.rows.length) throw fail(404, 'Request not found.')
      if ((await db.query('select id from quotes where request_id=$1', [requestId])).rows.length) throw fail(409, 'Artwork uploads close when the shop sends a quote.')
      const total = (await db.query('select count(*) as total from artwork where request_id=$1', [requestId])).rows[0].total
      if (Number(total) >= 5) throw fail(409, 'This request already has five files.')
      if (production) {
        await storage('artwork/' + object, { method: 'POST', headers: { 'Content-Type': mime }, body: req.body })
        uploaded = true
      }
      await db.query('insert into artwork (id,request_id,mime,object_path,local_data) values ($1,$2,$3,$4,$5)',
        [id, requestId, mime, object, production ? null : req.body])
    })
  } catch (error) {
    if (uploaded) await storage('artwork/' + object, { method: 'DELETE' }).catch(() => console.error('Artwork cleanup failed'))
    throw error
  }
  res.status(201).json({ id })
})
app.get('/api/artwork/:id', async (req, res) => {
  const id = z.uuid().parse(req.params.id)
  const staff = req.user.role === 'staff'
  const { rows: [file] } = await query(`select a.mime,a.object_path,a.local_data from artwork a
    join print_requests r on r.id=a.request_id where a.id=$1 ${staff ? '' : 'and r.customer_id=$2'}`,
    staff ? [id] : [id, req.user.id])
  if (!file) throw fail(404, 'Artwork not found.')
  const bytes = production
    ? Buffer.from(await (await storage('authenticated/artwork/' + file.object_path)).arrayBuffer())
    : Buffer.from(file.local_data)
  res.attachment('artwork.' + extensions[file.mime]).send(bytes)
})
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }))
app.use((err, _req, res, _next) => {
  if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.path.join('.') + ' is invalid.' })
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message })
  if (!err.status) console.error(err.code || err.name)
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Try again.' })
})
if (process.env.VERCEL !== '1') {
  const server = app.listen(Number(process.env.PORT || 4000), production ? '0.0.0.0' : '127.0.0.1', () => {
    console.log('PrintFlow API ready on ' + server.address().port)
  })
}

export default app
