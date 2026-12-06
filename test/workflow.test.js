import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('a print request becomes exactly one trackable order', { timeout: 30000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'printflow-'))
  const fakeGemini = `
    const liveFetch = globalThis.fetch
    globalThis.fetch = (url, options) => {
      if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) return liveFetch(url, options)
      const input = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text)
      const answer = input.job
        ? { summary: '500 bags', checks: ['Verify artwork'], customerReply: 'Please check the artwork.' }
        : { product: 'Paper bags', quantity: 500, purpose: 'Brownie boxes',
            dimensions: input.history.length ? '20 x 15 x 8 cm' : '', material: 'Kraft',
            printing: '', deadline: '', reply: input.history.length ? 'Ready to review.' : 'What size are the boxes?' }
      return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }))
    }
  `
  const child = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(fakeGemini), 'server/index.js'], {
    env: { ...process.env, PORT: '0', DATA_DIR: dir, NODE_ENV: 'test', DATABASE_URL: '',
      GEMINI_API_KEY: 'fixture', META_APP_SECRET: 'fixture-secret', META_WEBHOOK_TOKEN: 'fixture-token', META_PHONE_NUMBER_ID: '100' }
  })
  let output = ''
  child.stderr.on('data', chunk => { output += chunk })
  try {
    const port = await new Promise((resolve, reject) => {
      let stdout = ''
      child.stdout.on('data', chunk => {
        stdout += chunk
        const match = stdout.match(/PrintFlow API ready on (\d+)/)
        if (match) resolve(match[1])
      })
      child.once('error', reject)
      child.once('exit', code => reject(new Error('API exited ' + code + ': ' + output)))
    })
    const request = (path, role = 'customer', data, mime = 'application/json') => fetch(
      'http://127.0.0.1:' + port + '/api' + path, {
        headers: { ...(role ? { Authorization: 'Bearer demo-' + role } : {}), ...(data ? { 'Content-Type': mime } : {}) },
        ...(data ? { method: 'POST', body: mime === 'application/json' ? JSON.stringify(data) : data } : {})
      }
    )
    async function json(response, expected = 200) {
      const body = await response.json()
      assert.equal(response.status, expected, JSON.stringify(body))
      return body
    }
    assert.equal((await request('/requests', '')).status, 401)
    const initial = await json(await request('/intake'))
    const brief = { product: '', quantity: 0, purpose: '', dimensions: '', material: '', printing: '', deadline: '' }
    const firstTurn = await json(await request('/intake', 'customer', {
      revision: initial.revision, brief, message: 'Mujhe 500 kraft bags chahiye brownies ke liye.'
    }))
    assert.equal(firstTurn.messages[1].body, 'What size are the boxes?')
    assert.equal((await request('/intake', 'customer', { revision: 0, brief, message: 'Stale reply' })).status, 409)
    const secondTurn = await json(await request('/intake', 'customer', {
      revision: firstTurn.revision, brief: firstTurn.brief, message: '20 x 15 x 8 cm.'
    }))
    assert.equal(secondTurn.brief.dimensions, '20 x 15 x 8 cm')
    assert.deepEqual(await json(await request('/intake')), secondTurn)
    assert.deepEqual((await json(await request('/intake', 'other-customer'))).messages, [])
    const { id } = await json(await request('/requests', 'customer', {
      ...secondTurn.brief, deadline: null, intakeRevision: secondTurn.revision
    }), 201)
    assert.deepEqual((await json(await request('/intake'))).messages, [])
    const rate = { product: 'Paper bags', unitPaisa: 5025, setupPkr: 500, minimumQuantity: 100 }
    assert.equal((await request('/rates', 'customer', rate)).status, 403)
    assert.equal((await request('/rates', 'staff', rate)).status, 204)
    const aiReview = '/requests/' + id + '/ai-review'
    assert.equal((await request(aiReview, 'customer', {})).status, 403)
    assert.equal((await json(await request(aiReview, 'staff', {}))).summary, '500 bags')
    const webhookBody = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: '100' },
      messages: [{ from: '923000000000', id: 'fixture-1', timestamp: String(Math.floor(Date.now() / 1000)),
        type: 'text', text: { body: 'I need custom boxes.' } }]
    } }] }] })
    const signature = createHmac('sha256', 'fixture-secret').update(webhookBody).digest('hex')
    const webhook = value => fetch('http://127.0.0.1:' + port + '/api/webhooks/whatsapp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + value },
      body: webhookBody
    })
    assert.equal((await webhook('0'.repeat(64))).status, 401)
    assert.equal((await webhook(signature)).status, 200)
    assert.equal((await webhook(signature)).status, 200)
    assert.equal((await request('/whatsapp', 'customer')).status, 403)
    const [contact] = await json(await request('/whatsapp', 'staff'))
    assert.equal(contact.count, 1)
    const pdf = Buffer.from('%PDF-1.4\n%%EOF')
    assert.equal((await request('/requests/' + id + '/artwork', 'customer', Buffer.from('invalid'), 'application/pdf')).status, 415)
    const file = await json(await request('/requests/' + id + '/artwork', 'customer', pdf, 'application/pdf'), 201)
    assert.equal((await request('/artwork/' + file.id, '')).status, 401)
    assert.equal((await request('/artwork/' + file.id, 'other-customer')).status, 404)
    assert.deepEqual(await json(await request('/requests', 'other-customer')), [])
    const download = await request('/artwork/' + file.id, 'staff')
    assert.equal(download.status, 200)
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf)
    assert.equal((await request('/requests/' + id + '/notes', 'customer', { body: 'Test' })).status, 403)
    await json(await request('/requests/' + id + '/notes', 'staff', { body: 'Verify sample dimensions' }), 201)
    const [staffJob] = await json(await request('/requests', 'staff'))
    assert.equal(staffJob.notes[0].body, 'Verify sample dimensions')
    assert.equal(Number(staffJob.base_estimate), 25625)
    assert.deepEqual(staffJob.intake_messages, secondTurn.messages)
    const quote = { price: 25000, terms: 'Brown kraft, 20 × 15 × 8 cm', expires: '2099-12-31' }
    assert.equal((await request('/requests/' + id + '/quote', 'customer', quote)).status, 403)
    const old = await json(await request('/requests/' + id + '/quote', 'staff', quote), 201)
    const approved = await json(await request('/requests/' + id + '/quote', 'staff', { ...quote, price: 27500 }), 201)
    assert.equal((await request('/requests/' + id + '/accept', 'customer', { quoteId: old.id })).status, 409)
    assert.equal((await request('/requests/' + id + '/accept', 'other-customer', { quoteId: approved.id })).status, 404)
    const accepted = () => request('/requests/' + id + '/accept', 'customer', { quoteId: approved.id }).then(r => json(r))
    const [first, second] = await Promise.all([accepted(), accepted()])
    assert.deepEqual(first, second)
    assert.equal((await request('/requests/' + id + '/quote', 'staff', quote)).status, 409)
    const status = '/orders/' + first.id + '/status'
    assert.equal((await request(status, 'staff', { status: 'In production' })).status, 409)
    const proofPath = '/requests/' + id + '/proofs'
    const proof = await json(await request(proofPath, 'staff', pdf, 'application/pdf'), 201)
    const acceptProof = proofId => ({ proofId, decision: 'approved', comment: '' })
    assert.equal((await request(proofPath + '/review', 'other-customer', acceptProof(proof.id))).status, 404)
    const revised = await json(await request(proofPath, 'staff', pdf, 'application/pdf'), 201)
    assert.equal((await request(proofPath + '/review', 'customer', acceptProof(proof.id))).status, 409)
    assert.equal((await request(proofPath + '/review', 'customer', acceptProof(revised.id))).status, 204)
    assert.equal((await request(proofPath, 'customer', pdf, 'application/pdf')).status, 403)
    const messagesPath = '/requests/' + id + '/messages'
    await json(await request(messagesPath, 'staff', { body: 'Your proof is ready.' }), 201)
    const [reply] = await json(await request(messagesPath))
    assert.equal(reply.author_role, 'staff')
    assert.equal((await request(messagesPath, 'other-customer')).status, 404)
    assert.equal((await request(status, 'staff', { status: 'Ready' })).status, 409)
    assert.equal((await request(status, 'customer', { status: 'In production' })).status, 403)
    assert.equal((await request(status, 'staff', { status: 'In production' })).status, 204)
    const [job] = await json(await request('/requests'))
    assert.equal(job.quote.price_pkr, 27500)
    assert.equal(Object.hasOwn(job, 'notes'), false)
    assert.equal(job.order.status, 'In production')
    assert.deepEqual(job.events.map(e => e.status), ['Confirmed', 'In production'])
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
    await rm(dir, { recursive: true, force: true })
  }
})
