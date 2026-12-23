import express from 'express'
import { suggestions, suggestPrintBrief, suggestQuoteReview } from './intake.js'
import { emailConfigured, sendQuoteEmail, installWhatsApp, whatsappConfigured } from './channels.js'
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
app.use(express.json({
  limit: '96kb',
  verify(req, _res, body) {
    if (req.url?.split('?')[0] === '/api/webhooks/whatsapp') req.rawBody = body
  }
}))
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
  try {
    await query('select 1')
    res.json({ ok: true, demo: !production, ai: !!process.env.GEMINI_API_KEY,
      email: emailConfigured(), whatsapp: whatsappConfigured() })
  } catch (error) {
    // Keep dependency details out of the public response while preserving useful,
    // secret-safe Postgres diagnostics in the server logs.
    console.error('Health database check failed', {
      code: error.code || error.name,
      message: String(error.message || 'Database query failed').slice(0, 300),
      severity: error.severity,
      routine: error.routine
    })
    res.status(503).json({ ok: false, error: 'Database unavailable.' })
  }
})
const whatsapp = installWhatsApp(app, query, fail)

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
app.get('/api/whatsapp', whatsapp.list)
app.get('/api/whatsapp/:phone', whatsapp.thread)
app.post('/api/whatsapp/:phone', whatsapp.reply)
app.get('/api/rates', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  res.json((await query('select product,unit_paisa,setup_pkr,minimum_quantity from shop_rates order by product')).rows)
})
app.post('/api/rates', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  const rate = z.object({
    product: z.enum(['Custom boxes', 'Paper bags']),
    unitPaisa: z.number().int().min(1).max(10000000),
    setupPkr: z.number().int().min(0).max(10000000),
    minimumQuantity: z.number().int().min(1).max(1000000)
  }).parse(req.body)
  await query(`insert into shop_rates (product,unit_paisa,setup_pkr,minimum_quantity) values ($1,$2,$3,$4)
    on conflict (product) do update set unit_paisa=excluded.unit_paisa,setup_pkr=excluded.setup_pkr,
    minimum_quantity=excluded.minimum_quantity,updated_at=now()`, [rate.product, rate.unitPaisa, rate.setupPkr, rate.minimumQuantity])
  res.sendStatus(204)
})
app.get('/api/requests', async (req, res) => {
  const staff = req.user.role === 'staff'
  const { rows } = await query(`
    select r.*, row_to_json(q) as quote, row_to_json(o) as "order",
      coalesce(e.events, '[]'::json) as events,
      coalesce((select intake_messages from request_conversations where request_id=r.id), '[]'::jsonb) as intake_messages,
      coalesce((select json_agg(json_build_object('id', a.id, 'mime', a.mime) order by a.created_at)
        from artwork a where a.request_id = r.id and a.kind='customer'), '[]'::json) as artwork,
      coalesce((select json_agg(json_build_object('id', a.id, 'mime', a.mime, 'decision', pr.decision,
        'comment', pr.comment, 'created_at', a.created_at) order by a.created_at, a.id)
        from artwork a left join proof_reviews pr on pr.artwork_id=a.id
        where a.request_id=r.id and a.kind='proof'), '[]'::json) as proofs
      ${staff ? `,coalesce((select json_agg(json_build_object('id', n.id, 'body', n.body, 'at', n.created_at)
        order by n.created_at) from staff_notes n where n.request_id = r.id), '[]'::json) as notes,
        rate.minimum_quantity,
        case when r.quantity >= rate.minimum_quantity then
          ceil(r.quantity::numeric * rate.unit_paisa / 100) + rate.setup_pkr end as base_estimate` : ''}
    from print_requests r
    left join lateral (select quotes.id, revision, price_pkr, terms, expires_on::text
      ${staff ? ',n.status as email_status' : ''}
      from quotes ${staff ? 'left join quote_notifications n on n.quote_id=quotes.id' : ''}
      where request_id = r.id order by revision desc limit 1) q on true
    left join orders o on o.request_id = r.id
    left join lateral (select json_agg(json_build_object('status', status, 'at', created_at) order by created_at, id) events
      from order_events where order_id = o.id) e on true
    ${staff ? 'left join shop_rates rate on rate.product=r.product' : ''}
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
  const revision = z.number().int().nonnegative().optional().parse(req.body.intakeRevision)
  await transaction(async db => {
    let draft
    if (revision !== undefined) {
      draft = (await db.query('select messages,revision from intake_drafts where customer_id=$1 for update', [req.user.id])).rows[0]
      if ((draft?.revision || 0) !== revision) throw fail(409, 'Refresh the chat before submitting this request.')
    }
    await db.query(`insert into print_requests
      (id,customer_id,product,quantity,purpose,dimensions,material,printing,deadline)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, req.user.id, v.product, v.quantity, v.purpose, v.dimensions, v.material, v.printing, v.deadline])
    if (draft?.messages.length) {
      await db.query('insert into request_conversations (request_id,intake_messages) values ($1,$2)', [id, JSON.stringify(draft.messages)])
      await db.query("update intake_drafts set messages='[]',brief='{}',revision=revision+1,updated_at=now() where customer_id=$1", [req.user.id])
    }
  })
  res.status(201).json({ id })
})
async function visibleRequest(req) {
  const id = z.uuid().parse(req.params.id)
  const staff = req.user.role === 'staff'
  const { rows } = await query('select id from print_requests where id=$1' + (staff ? '' : ' and customer_id=$2'),
    staff ? [id] : [id, req.user.id])
  if (!rows.length) throw fail(404, 'Request not found.')
  return id
}
app.post('/api/requests/:id/ai-review', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  const key = process.env.GEMINI_API_KEY
  if (!key) throw fail(503, 'AI review is unavailable.')
  const id = await visibleRequest(req)
  await useAiQuota(req.user.id)
  const job = (await query(`select product,quantity,purpose,dimensions,material,printing,deadline
    from print_requests where id=$1`, [id])).rows[0]
  const { rows } = await query(`select body from request_messages where request_id=$1 and author_role='customer'
    order by created_at desc,id desc limit 5`, [id])
  try {
    res.json(await suggestQuoteReview({ key, model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      input: { job, customerMessages: rows.map(row => row.body).reverse() } }))
  } catch {
    throw fail(503, 'AI review is temporarily unavailable.')
  }
})
app.get('/api/requests/:id/messages', async (req, res) => {
  const id = await visibleRequest(req)
  const { rows } = await query(`select * from (
    select id,author_role,body,created_at from request_messages where request_id=$1 order by created_at desc,id desc limit 200
  ) recent order by created_at,id`, [id])
  res.json(rows)
})
app.post('/api/requests/:id/messages', async (req, res) => {
  const id = await visibleRequest(req)
  const body = text(2000).min(1).parse(req.body.body)
  const { rows } = await query(`insert into request_messages (id,request_id,author_role,body)
    values ($1,$2,$3,$4) returning id,author_role,body,created_at`, [randomUUID(), id, req.user.role, body])
  res.status(201).json(rows[0])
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
app.post('/api/requests/:id/quote-email', async (req, res) => {
  if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
  if (!production || !emailConfigured()) throw fail(503, 'Quote email is unavailable.')
  const id = z.uuid().parse(req.params.id)
  const quote = await transaction(async db => {
    const request = (await db.query('select customer_id from print_requests where id=$1 for update', [id])).rows[0]
    if (!request) throw fail(404, 'Request not found.')
    const latest = (await db.query('select id,revision,expires_on::text from quotes where request_id=$1 order by revision desc limit 1', [id])).rows[0]
    if (!latest || latest.expires_on < today()) throw fail(409, 'Send a current quote first.')
    const user = (await db.query('select email from auth.users where id::text=$1 and email_confirmed_at is not null', [request.customer_id])).rows[0]
    if (!user?.email) throw fail(409, 'The customer has no confirmed email address.')
    const claim = await db.query(`insert into quote_notifications (quote_id,status) values ($1,'sending')
      on conflict (quote_id) do update set status='sending',updated_at=now()
      where quote_notifications.status='failed' or
      (quote_notifications.status='sending' and quote_notifications.updated_at < now() - interval '2 minutes')
      returning quote_id`, [latest.id])
    if (!claim.rows.length) throw fail(409, 'This notification was already submitted or is still being processed.')
    return { ...latest, email: user.email }
  })
  try {
    await sendQuoteEmail({ ...quote, requestId: id })
  } catch {
    await query("update quote_notifications set status='failed',updated_at=now() where quote_id=$1", [quote.id])
    throw fail(502, 'Email submission could not be confirmed. The quote remains available in the portal.')
  }
  await query("update quote_notifications set status='sent',updated_at=now() where quote_id=$1", [quote.id])
  res.sendStatus(204)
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
    const order = (await db.query('select request_id,status from orders where id=$1 for update', [id])).rows[0]
    if (!order) throw fail(404, 'Order not found.')
    if (order.status === status) return
    if (stages[stages.indexOf(order.status) + 1] !== status) throw fail(409, 'Select the next production stage.')
    if (status === 'In production') {
      const proof = (await db.query(`select p.decision from artwork a left join proof_reviews p on p.artwork_id=a.id
        where a.request_id=$1 and a.kind='proof' order by a.created_at desc,a.id desc limit 1`, [order.request_id])).rows[0]
      if (proof?.decision !== 'approved') throw fail(409, 'The customer must approve the latest proof before production.')
    }
    await db.query('update orders set status=$1 where id=$2', [status, id])
    await db.query('insert into order_events (id,order_id,actor_id,status) values ($1,$2,$3,$4)', [randomUUID(), id, req.user.id, status])
  })
  res.sendStatus(204)
})

const emptyDraft = { messages: [], brief: {}, revision: 0 }
const draftFor = async id => (await query(
  'select messages,brief,revision from intake_drafts where customer_id=$1', [id]
)).rows[0] || emptyDraft

app.get('/api/intake', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  res.json(await draftFor(req.user.id))
})

app.post('/api/intake/reset', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  await query(`insert into intake_drafts (customer_id,revision) values ($1,1)
    on conflict (customer_id) do update set messages='[]',brief='{}',revision=intake_drafts.revision+1,updated_at=now()`, [req.user.id])
  res.json(await draftFor(req.user.id))
})

app.post('/api/intake', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  const key = process.env.GEMINI_API_KEY
  if (!key) throw fail(503, 'AI is unavailable. You can still complete the form manually.')
  const input = z.object({
    message: text(2000).min(1),
    brief: suggestions,
    revision: z.number().int().nonnegative()
  }).parse(req.body)
  const draft = await draftFor(req.user.id)
  if (draft.revision !== input.revision) throw fail(409, 'This chat changed in another tab. Refresh to load it.')
  if (draft.messages.length >= 24) throw fail(409, 'Review the brief and send it to the shop, or start a new chat.')
  await useAiQuota(req.user.id)
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
  let answer
  try {
    answer = await suggestPrintBrief({ key, model, date: today(), confirmed: input.brief, history: draft.messages, message: input.message })
  } catch {
    throw fail(503, 'AI is temporarily unavailable. Your draft is safe. You can complete the form manually.')
  }
  const { reply, ...brief } = answer
  if (brief.deadline && brief.deadline < today()) brief.deadline = ''
  const messages = [...draft.messages, { role: 'customer', body: input.message }, { role: 'assistant', body: reply }]
  const { rows } = input.revision === 0
    ? await query(`insert into intake_drafts (customer_id,messages,brief,revision) values ($1,$2,$3,1)
        on conflict (customer_id) do nothing returning messages,brief,revision`,
      [req.user.id, JSON.stringify(messages), JSON.stringify(brief)])
    : await query(`update intake_drafts set messages=$2,brief=$3,revision=revision+1,updated_at=now()
        where customer_id=$1 and revision=$4 returning messages,brief,revision`,
      [req.user.id, JSON.stringify(messages), JSON.stringify(brief), input.revision])
  if (!rows.length) throw fail(409, 'This chat changed in another tab. Refresh to load it.')
  res.json(rows[0])
})

async function useAiQuota(userId) {
  const quota = await query(`insert into ai_usage (customer_id,window_start,count) values ($1,now(),1)
    on conflict (customer_id) do update set
      count=case when ai_usage.window_start <= now() - interval '1 minute' then 1 else ai_usage.count+1 end,
      window_start=case when ai_usage.window_start <= now() - interval '1 minute' then now() else ai_usage.window_start end
    where ai_usage.window_start <= now() - interval '1 minute' or ai_usage.count < 4
    returning count`, [userId])
  if (!quota.rows.length) throw fail(429, 'Please wait a minute before using AI again.')
}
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
const uploadArtwork = kind => async (req, res) => {
  const isProof = kind === 'proof'
  if (req.user.role !== (isProof ? 'staff' : 'customer')) throw fail(403, 'You do not have permission to upload this file.')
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
      if (isProof) {
        const order = (await db.query('select status from orders where request_id=$1 for update', [requestId])).rows[0]
        if (order?.status !== 'Confirmed') throw fail(409, 'Proofs can be uploaded after quote acceptance and before production.')
      } else {
        const own = await db.query('select id from print_requests where id=$1 and customer_id=$2 for update', [requestId, req.user.id])
        if (!own.rows.length) throw fail(404, 'Request not found.')
        if ((await db.query('select id from quotes where request_id=$1', [requestId])).rows.length) throw fail(409, 'Artwork uploads close when the shop sends a quote.')
      }
      const total = (await db.query('select count(*) as total from artwork where request_id=$1 and kind=$2', [requestId, kind])).rows[0].total
      if (Number(total) >= (isProof ? 20 : 5)) throw fail(409, 'This request has reached the upload limit.')
      if (production) {
        await storage('artwork/' + object, { method: 'POST', headers: { 'Content-Type': mime }, body: req.body })
        uploaded = true
      }
      await db.query('insert into artwork (id,request_id,mime,object_path,local_data,kind) values ($1,$2,$3,$4,$5,$6)',
        [id, requestId, mime, object, production ? null : req.body, kind])
    })
  } catch (error) {
    if (uploaded) await storage('artwork/' + object, { method: 'DELETE' }).catch(() => console.error('Artwork cleanup failed'))
    throw error
  }
  res.status(201).json({ id })
}
const rawArtwork = express.raw({ type: Object.keys(extensions), limit: '4mb' })
app.post('/api/requests/:id/artwork', rawArtwork, uploadArtwork('customer'))
app.post('/api/requests/:id/proofs', rawArtwork, uploadArtwork('proof'))

app.post('/api/requests/:id/proofs/review', async (req, res) => {
  if (req.user.role !== 'customer') throw fail(403, 'Customer access required.')
  const requestId = await visibleRequest(req)
  const { proofId, decision, comment } = z.object({
    proofId: z.uuid(), decision: z.enum(['approved','changes_requested']), comment: text(1000)
  }).parse(req.body)
  if (decision === 'changes_requested' && !comment) throw fail(400, 'Explain the changes you need.')
  await transaction(async db => {
    const order = (await db.query('select status from orders where request_id=$1 for update', [requestId])).rows[0]
    if (order?.status !== 'Confirmed') throw fail(409, 'This order is no longer awaiting proof review.')
    const latest = (await db.query(`select id from artwork where request_id=$1 and kind='proof'
      order by created_at desc,id desc limit 1`, [requestId])).rows[0]
    if (latest?.id !== proofId) throw fail(409, 'Refresh to review the latest proof.')
    const previous = (await db.query('select decision,comment from proof_reviews where artwork_id=$1', [proofId])).rows[0]
    if (previous?.decision === decision && previous.comment === comment) return
    if (previous) throw fail(409, 'This proof already has a decision. Message the shop if anything has changed.')
    await db.query('insert into proof_reviews (artwork_id,customer_id,decision,comment) values ($1,$2,$3,$4)',
      [proofId, req.user.id, decision, comment])
  })
  res.sendStatus(204)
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
  // Bind all interfaces locally so the WAHA Docker container can reach the API
  // through host.docker.internal. Production is already expected to be behind
  // the platform firewall and proxy.
  const server = app.listen(Number(process.env.PORT || 4000), '0.0.0.0', () => {
    console.log('PrintFlow API ready on ' + server.address().port)
  })
}

export default app
