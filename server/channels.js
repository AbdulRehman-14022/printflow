import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export function emailConfigured() {
  return Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL && process.env.WEB_ORIGIN)
}

export async function sendQuoteEmail({ id, email, requestId, revision }) {
  const link = new URL(process.env.WEB_ORIGIN)
  link.searchParams.set('job', requestId)
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-key': process.env.BREVO_API_KEY },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      sender: { email: process.env.BREVO_SENDER_EMAIL, name: process.env.BREVO_SENDER_NAME || 'PrintFlow' },
      to: [{ email }],
      subject: 'Your PrintFlow quotation is ready',
      textContent: 'Quotation revision ' + revision + ' is ready. Sign in to review it: ' + link,
      headers: { IdempotencyKey: id }
    })
  })
  if (response.ok) return
  const { code } = await response.json().catch(() => ({}))
  if (code !== 'duplicate_parameter') throw new Error('Brevo did not accept the email')
}

export function whatsappConfigured() {
  return Boolean(process.env.META_APP_SECRET && process.env.META_WEBHOOK_TOKEN && process.env.META_PHONE_NUMBER_ID)
}

function signatureValid(bytes, signature) {
  if (!Buffer.isBuffer(bytes) || !/^sha256=[0-9a-f]{64}$/i.test(signature || '')) return false
  const actual = Buffer.from(signature.slice(7), 'hex')
  const expected = createHmac('sha256', process.env.META_APP_SECRET).update(bytes).digest()
  return timingSafeEqual(actual, expected)
}

const inbound = z.object({
  id: z.string().min(1).max(256), from: z.string().regex(/^\d{7,16}$/),
  timestamp: z.string().regex(/^\d{10}$/),
  type: z.literal('text'), text: z.object({ body: z.string().trim().min(1).max(4096) })
})

export function installWhatsApp(app, query, fail) {
  app.get('/api/webhooks/whatsapp', (req, res) => {
    if (!whatsappConfigured()) return res.sendStatus(404)
    if (req.query['hub.mode'] !== 'subscribe' || req.query['hub.verify_token'] !== process.env.META_WEBHOOK_TOKEN) {
      return res.sendStatus(403)
    }
    const challenge = z.string().regex(/^\d{1,30}$/).parse(req.query['hub.challenge'])
    res.type('text/plain').send(challenge)
  })

  app.post('/api/webhooks/whatsapp', async (req, res) => {
    if (!whatsappConfigured()) return res.sendStatus(404)
    if (!signatureValid(req.rawBody, req.get('X-Hub-Signature-256'))) return res.sendStatus(401)
    for (const entry of req.body?.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value
        if (change.field !== 'messages' || value?.metadata?.phone_number_id !== process.env.META_PHONE_NUMBER_ID) continue
        for (const item of value.messages || []) {
          const parsed = inbound.safeParse(item)
          if (!parsed.success) continue
          const message = parsed.data
          await query(`insert into whatsapp_messages (provider_id,phone,body,direction,created_at)
            values ($1,$2,$3,'inbound',least(now(),to_timestamp($4))) on conflict (provider_id) do nothing`,
            [message.id, message.from, message.text.body, Number(message.timestamp)])
        }
      }
    }
    res.sendStatus(200)
  })

  return {
    async list(req, res) {
      if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
      const { rows } = await query(`select phone,max(created_at) as updated_at,count(*)::int as count
        from whatsapp_messages group by phone order by updated_at desc limit 100`)
      res.json(rows)
    },
    async thread(req, res) {
      if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
      const phone = z.string().regex(/^\d{7,16}$/).parse(req.params.phone)
      const { rows } = await query(`select * from (
        select provider_id as id,body,created_at,case direction when 'inbound' then 'customer' else 'staff' end as author_role
        from whatsapp_messages where phone=$1 order by created_at desc,provider_id desc limit 100
      ) recent order by created_at,id`, [phone])
      res.json(rows)
    },
    async reply(req, res) {
      if (req.user.role !== 'staff') throw fail(403, 'Staff access required.')
      const phone = z.string().regex(/^\d{7,16}$/).parse(req.params.phone)
      const body = z.string().trim().min(1).max(2000).parse(req.body.body)
      const { META_PHONE_NUMBER_ID, META_ACCESS_TOKEN, META_GRAPH_VERSION } = process.env
      if (!whatsappConfigured() || !META_ACCESS_TOKEN || !/^v\d+\.\d+$/.test(META_GRAPH_VERSION || '')) {
        throw fail(503, 'WhatsApp replies are unavailable.')
      }
      const { rows } = await query(`select 1 from whatsapp_messages where phone=$1 and direction='inbound'
        and created_at > now() - interval '23 hours 55 minutes' limit 1`, [phone])
      if (!rows.length) throw fail(409, 'The WhatsApp reply window has closed. Wait for the customer to send another message.')
      const url = 'https://graph.facebook.com/' + META_GRAPH_VERSION + '/' + encodeURIComponent(META_PHONE_NUMBER_ID) + '/messages'
      const result = await fetch(url, {
        method: 'POST', headers: { Authorization: 'Bearer ' + META_ACCESS_TOKEN, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ messaging_product: 'whatsapp', to: phone, type: 'text', text: { body } })
      }).catch(() => null)
      if (!result?.ok) throw fail(502, 'WhatsApp did not confirm the send. Check the conversation before retrying.')
      const { messages } = await result.json()
      if (!messages?.[0]?.id) throw fail(502, 'WhatsApp did not return a message ID.')
      await query("insert into whatsapp_messages (provider_id,phone,body,direction) values ($1,$2,$3,'outbound') on conflict do nothing",
        [messages[0].id, phone, body])
      res.sendStatus(201)
    }
  }
}
