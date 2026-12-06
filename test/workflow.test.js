import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('a print request becomes exactly one trackable order', { timeout: 30000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'printflow-'))
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: '0', DATA_DIR: dir, NODE_ENV: 'test', DATABASE_URL: '', GEMINI_API_KEY: '' }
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
    const { id } = await json(await request('/requests', 'customer', {
      product: 'Paper bags', quantity: 500, purpose: 'Brownie boxes', dimensions: '', material: '', printing: '', deadline: null
    }), 201)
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
