import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

const API = (import.meta.env.VITE_API_URL || '') + '/api'
const blank = { product: '', quantity: '', purpose: '', dimensions: '', material: '', printing: '', deadline: '' }
const stages = ['Confirmed', 'In production', 'Ready', 'Completed']
const money = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 })
const date = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())

async function api(path, token, payload) {
  const response = await fetch(API + path, {
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {})
  })
  if (response.status === 204) return
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'The request failed.')
  return data
}

function App() {
  const [health, setHealth] = useState(null)
  const [token, setToken] = useState('')
  const [user, setUser] = useState(null)
  const [requests, setRequests] = useState([])
  const [form, setForm] = useState(blank)
  const [description, setDescription] = useState('')
  const [question, setQuestion] = useState('')
  const [selected, setSelected] = useState('new')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [proof, setProof] = useState(true)

  useEffect(() => {
    api('/health').then(setHealth).catch(() => setNotice({ error: true, text: 'The API is unavailable. Try refreshing in a moment.' }))
  }, [])
  const record = requests.find(item => item.id === selected)
  const staff = user?.role === 'staff'
  const refresh = async (key = token) => setRequests(await api('/requests', key))

  async function run(action) {
    setNotice(null)
    setBusy(true)
    try { await action() }
    catch (error) { setNotice({ error: true, text: error.message }) }
    finally { setBusy(false) }
  }

  async function signIn(key) {
    const account = await api('/me', key)
    await refresh(key)
    setUser(account)
    setToken(key)
    setSelected(account.role === 'staff' ? '' : 'new')
  }

  function signOut() {
    setRequests([])
    setToken('')
    setUser(null)
    setSelected('new')
    setForm(blank)
    setDescription('')
    setQuestion('')
    setNotice(null)
  }

  async function signInWithPassword(event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const signup = event.nativeEvent.submitter?.value === 'signup'
    await run(async () => {
      const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
      const url = import.meta.env.VITE_SUPABASE_URL
      if (!url || !key) throw new Error('Sign-in configuration is missing.')
      const authPath = signup ? 'signup' : 'token?grant_type=password'
      const response = await fetch(url + '/auth/v1/' + authPath, {
        method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: values.get('email'), password: values.get('password') })
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.msg || body.error_description || 'Sign-in failed.')
      if (body.access_token) await signIn(body.access_token)
      else setNotice({ text: 'Check your inbox to confirm your account, then sign in.' })
    })
  }

  async function extract() {
    await run(async () => {
      const result = await api('/intake', token, { description })
      setForm(previous => Object.fromEntries(Object.entries(previous).map(([field, value]) => [field, value || result[field] || ''])))
      setQuestion(result.question)
      setNotice({ text: 'Review the suggested details before sending your request.' })
    })
  }

  function submitRequest(event) {
    event.preventDefault()
    void run(async () => {
      const result = await api('/requests', token, { ...form, quantity: Number(form.quantity), deadline: form.deadline || null })
      await refresh()
      setSelected(result.id)
      setForm(blank)
      setDescription('')
      setQuestion('')
      setNotice({ text: 'Request sent to the print shop.' })
    })
  }

  function submitQuote(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void run(async () => {
      await api('/requests/' + record.id + '/quote', token, { price: Number(data.get('price')), terms: data.get('terms'), expires: data.get('expires') })
      await refresh()
      setNotice({ text: 'Quote sent to the customer.' })
    })
  }

  function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void run(async () => {
      const result = await fetch(API + '/requests/' + record.id + '/artwork', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': file.type }, body: file
      })
      if (!result.ok) throw new Error((await result.json()).error)
      await refresh()
      setNotice({ text: 'Artwork uploaded.' })
    })
  }

  function download(file) {
    void run(async () => {
      const result = await fetch(API + '/artwork/' + file.id, { headers: { Authorization: 'Bearer ' + token } })
      if (!result.ok) throw new Error('Artwork could not be downloaded.')
      const url = URL.createObjectURL(await result.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = 'printflow-artwork.' + ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' }[file.mime])
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  const change = event => setForm(old => ({ ...old, [event.target.name]: event.target.value }))
  const pick = id => { setSelected(id); setNotice(null) }

  return <>
    <header className="top"><div className="top-inner"><div className="brand"><span className="mark" aria-hidden="true"><i></i><i></i><i></i></span>PrintFlow<span className="brand-dot">.</span></div>
      {user ? <div className="top-actions"><span>{staff ? 'Staff dashboard' : 'Customer portal'}</span><button className="quiet" onClick={signOut} disabled={busy}>Sign out</button></div>
        : <nav className="site-nav" aria-label="Main navigation"><a href="#process">How it works</a>
          {health?.demo ? <button className="quiet" disabled={busy} onClick={() => run(() => signIn('demo-staff'))}>Staff dashboard <span aria-hidden="true">↗</span></button>
            : <a className="quiet" href="#access">Sign in <span aria-hidden="true">↗</span></a>}</nav>}</div></header>
    <main className={user ? 'workspace' : 'welcome'}>
      {!user ? <>
        <section className="hero" aria-labelledby="landing-title">
          <div className="hero-copy"><p className="eyebrow">Custom packaging <span aria-hidden="true">/</span> Lahore</p>
            <h1 id="landing-title">From idea<br />to <em>print.</em></h1>
            <p className="intro">Custom boxes and paper bags, quoted by your print shop. Send your specs, approve the price, and follow the job through production.</p>
            <div className="hero-actions">
              {health?.demo ? <button className="primary" disabled={busy} onClick={() => run(() => signIn('demo-customer'))}>Start a quote <span aria-hidden="true">↗</span></button>
                : <a className="primary" href="#access">Start a quote <span aria-hidden="true">↗</span></a>}
              <a className="text-link" href="#process">See the process <span aria-hidden="true">↓</span></a>
            </div>
            {health?.demo && notice && <Message notice={notice} />}
          </div>
          <figure className={'print-proof' + (proof ? ' proof-ink' : '')}>
            <div className="proof-head"><span aria-hidden="true" className="registration">⊕</span><span>Packaging sample</span>
              <button className="proof-toggle" type="button" aria-pressed={proof} onClick={() => setProof(value => !value)}>Ink preview</button></div>
            <div className="proof-image"><img src="/packaging-studio.jpg" width="1536" height="1024" fetchPriority="high"
              alt="Cobalt and kraft mailer boxes, a printed paper bag, and swatches of paper" /></div>
            <figcaption><span>Paperboard &amp; kraft</span><span className="swatches" aria-hidden="true"><i></i><i></i><i></i><i></i></span></figcaption>
          </figure>
        </section>
        <section id="process" className="process" aria-labelledby="process-title">
          <h2 id="process-title">How it works</h2>
          <ol>
            <li><h3>Describe the job</h3><p>Share what you know in English, Urdu, or Roman Urdu. Add dimensions, materials, and artwork as you go.</p></li>
            <li><h3>Approve the quote</h3><p>The shop reviews your specs and sends the final price in PKR for your approval.</p></li>
            <li><h3>Track production</h3><p>Check when your job goes into production and when it’s ready.</p></li>
          </ol>
        </section>
        {!health?.demo && <section id="access" className="panel login"><h2>Sign in to PrintFlow</h2>
          {health ? <form className="stack" onSubmit={signInWithPassword}><label>Email<input name="email" type="email" autoComplete="email" required /></label>
              <label>Password<input name="password" type="password" autoComplete="current-password" minLength={8} required /></label>
              <button className="primary" disabled={busy}>Sign in</button>
              <button className="quiet" value="signup" disabled={busy}>Create customer account</button></form>
              : !notice && <p role="status">Connecting to PrintFlow…</p>}
          {notice && <Message notice={notice} />}
        </section>}
        <footer className="landing-footer"><strong>PrintFlow<span className="brand-dot">.</span></strong><span>Custom printing &amp; packaging · Lahore</span></footer>
      </> : <>
        <section className="page-title"><div><p className="eyebrow">{staff ? 'Print shop' : 'Customer portal'}</p><h1>{staff ? 'Jobs & quotations' : 'Your print jobs'}</h1></div>
          <button className="quiet" onClick={() => run(() => refresh())} disabled={busy}>Refresh</button></section>
        {staff && <section className="metrics" aria-label="Job totals">
          <Count label="Inquiries" value={requests.length} /><Count label="Awaiting approval" value={requests.filter(r => r.quote && !r.order).length} />
          <Count label="In production" value={requests.filter(r => r.order?.status === 'In production').length} />
          <Count label="Accepted quote value" value={money.format(requests.reduce((total, r) => total + (r.order ? r.quote.price_pkr : 0), 0))} />
        </section>}
        {notice && <Message notice={notice} />}
        <div className="layout">
          <aside className="panel queue"><h2>{staff ? 'Request queue' : 'Requests'}</h2>
            {!staff && <button className="primary" onClick={() => pick('new')}>New quote request</button>}
            {requests.length === 0 && <p>No requests yet.</p>}
            {requests.map(r => <button key={r.id} className={selected === r.id ? 'job active' : 'job'} aria-pressed={selected === r.id} onClick={() => pick(r.id)}>
              <strong>{r.product}</strong><span>{r.quantity} units · {r.order?.status || (r.quote ? 'Quoted' : 'Awaiting review')}</span></button>)}
          </aside>
          {selected === 'new' && !staff ? <section className="panel detail"><h2>Request a quotation</h2>
            <p>Tell the shop what you need. You can leave uncertain specifications for staff to review.</p>
            {health?.ai && <div className="assistant"><label>Describe your print job<textarea dir="auto" value={description} maxLength={2000} onChange={e => setDescription(e.target.value)} placeholder="English, Urdu, or Roman Urdu" /></label>
              <p>Use sample specifications and leave contact details out of the description sent to AI.</p>
              <button className="quiet" onClick={extract} disabled={busy || description.trim().length < 5}>Suggest specifications</button>
              {question && <p dir="auto">{question}</p>}</div>}
            <form className="stack" onSubmit={submitRequest}>
              <div className="fields"><label>Product<select name="product" value={form.product} onChange={change} required><option value="">Choose a product</option><option>Custom boxes</option><option>Paper bags</option></select></label>
              <label>Quantity<input name="quantity" type="number" min="1" max="1000000" value={form.quantity} onChange={change} required /></label></div>
              <label>What will you use it for?<input name="purpose" maxLength={500} value={form.purpose} onChange={change} placeholder="e.g. Individually boxed brownies" /></label>
              <div className="fields"><label>Dimensions<input name="dimensions" maxLength={150} value={form.dimensions} onChange={change} placeholder="e.g. 20 × 15 × 8 cm" /></label>
              <label>Material<input name="material" list="materials" maxLength={150} value={form.material} onChange={change} placeholder="Select or describe a material" />
                <datalist id="materials">{(form.product === 'Paper bags' ? ['Brown kraft paper', 'White kraft paper'] : ['Kraft cardboard', 'White paperboard', 'Corrugated cardboard']).map(material => <option key={material} value={material} />)}</datalist>
              </label>
              <label>Printing<input name="printing" maxLength={150} value={form.printing} onChange={change} placeholder="e.g. One-color logo" /></label>
              <label>Needed by<input type="date" name="deadline" min={date()} value={form.deadline} onChange={change} /></label></div>
              <button className="primary" disabled={busy}>Send request</button>
            </form></section> : record ? <section className="panel detail" key={record.id}>
              <div className="record-title"><h2>{record.product}</h2><span className="pill">{record.order?.status || (record.quote ? 'Quoted' : 'Awaiting review')}</span></div>
              <dl className="specs">{[['Quantity', record.quantity + ' units'], ['Purpose', record.purpose], ['Dimensions', record.dimensions], ['Material', record.material], ['Printing', record.printing], ['Needed by', record.deadline?.slice(0, 10)]].map(([label,value]) =>
                <div key={label}><dt>{label}</dt><dd dir="auto">{value || 'Needs shop review'}</dd></div>)}</dl>
              {staff && <section className="sub"><h3>Internal notes</h3>
                {(record.notes || []).map(note => <div className="staff-note" key={note.id}>
                  <p className="terms" dir="auto">{note.body}</p>
                  <small>{new Date(note.at).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}</small></div>)}
                <form className="stack" onSubmit={event => {
                  event.preventDefault()
                  const form = event.currentTarget
                  const body = new FormData(form).get('note')
                  void run(async () => {
                    await api('/requests/' + record.id + '/notes', token, { body })
                    await refresh()
                    form.reset()
                    setNotice({ text: 'Internal note added.' })
                  })
                }}><label>Note for shop staff<textarea name="note" maxLength={1000} required /></label>
                  <button className="quiet" disabled={busy}>Add note</button></form>
              </section>}
              <section className="sub"><h3>Artwork</h3>
                {record.artwork.length === 0 && <p>No artwork attached.</p>}
                {record.artwork.map((file, index) => <p key={file.id}><button className="quiet" disabled={busy} onClick={() => download(file)}>Download artwork {index + 1}</button></p>)}
                {!staff && !record.quote && record.artwork.length < 5 && <label>Attach artwork (PNG, JPEG, PDF, up to 5 MB)
                  <input type="file" accept="image/png,image/jpeg,application/pdf" disabled={busy} onChange={upload} /></label>}
              </section>
              {record.quote && <section className="sub"><h3>Quotation · Revision {record.quote.revision}</h3><strong className="price">{money.format(record.quote.price_pkr)}</strong>
                <p className="terms" dir="auto">{record.quote.terms}</p><p>Valid through {record.quote.expires_on}</p>
                {!staff && !record.order && <button className="primary" disabled={busy || record.quote.expires_on < date()} onClick={() => run(async () => {
                  await api('/requests/' + record.id + '/accept', token, { quoteId: record.quote.id })
                  await refresh()
                  setNotice({ text: 'Quote accepted. Your order is confirmed.' })
                })}>Accept quote</button>}</section>}
              {staff && !record.order && <form className="sub stack" key={record.quote?.id} onSubmit={submitQuote}><h3>{record.quote ? 'Send revised quote' : 'Prepare quotation'}</h3>
                <div className="fields"><label>Final price (PKR)<input name="price" type="number" min="1" max="100000000" defaultValue={record.quote?.price_pkr} required /></label>
                <label>Valid through<input name="expires" type="date" min={date()} defaultValue={record.quote?.expires_on} required /></label></div>
                <label>Approved specifications and terms<textarea name="terms" maxLength={2000} defaultValue={record.quote?.terms} required /></label>
                <button className="primary" disabled={busy}>Send quotation</button></form>}
              {record.order && <section className="sub"><h3>Production timeline</h3>
                <ol className="timeline">{record.events.map((event, i) => <li key={i}><strong>{event.status}</strong><span>{new Date(event.at).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}</span></li>)}</ol>
                {staff && record.order.status !== 'Completed' && <button className="primary" disabled={busy} onClick={() => run(async () => {
                  await api('/orders/' + record.order.id + '/status', token, { status: stages[stages.indexOf(record.order.status) + 1] })
                  await refresh()
                })}>Move to {stages[stages.indexOf(record.order.status) + 1]}</button>}</section>}
            </section> : <section className="panel detail"><h2>Job details</h2><p>Select a request to review its specifications and quotation.</p></section>}
        </div>
      </>}
    </main>
  </>
}
function Message({ notice }) { return <div className={notice.error ? 'notice error' : 'notice'} role={notice.error ? 'alert' : 'status'}>{notice.text}</div> }
function Count({ label, value }) { return <div className="panel metric"><span>{label}</span><strong>{value}</strong></div> }

createRoot(document.getElementById('root')).render(<App />)
