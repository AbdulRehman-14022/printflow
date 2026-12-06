import React, { useEffect, useState } from 'react'

export function Transcript({ messages, staff = false }) {
  if (!messages.length) return null
  const names = { assistant: 'PrintFlow AI', customer: staff ? 'Customer' : 'You', staff: staff ? 'Print shop (you)' : 'Print shop' }
  return <ol className="conversation" aria-label="Conversation" aria-live="polite">
    {messages.map((message, index) => {
      const role = message.role || message.author_role
      return <li key={message.id || index} className={'message message-' + role}>
        <strong>{names[role]}</strong>
        <p dir="auto">{message.body}</p>
      </li>
    })}
  </ol>
}

export function JobConversation({ record, staff, busy, run, request, refreshKey, ai }) {
  const [messages, setMessages] = useState([])
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [review, setReview] = useState(null)
  const path = '/requests/' + record.id + '/messages'
  useEffect(() => {
    let active = true
    request(path).then(rows => {
      if (active) { setMessages(rows); setError('') }
    }).catch(() => {
      if (active) setError('The conversation could not be loaded. Use Refresh to try again.')
    })
    return () => { active = false }
  }, [path, refreshKey, request])
  function send(event) {
    event.preventDefault()
    void run(async () => {
      const message = await request(path, { body })
      setMessages(previous => previous.some(row => row.id === message.id) ? previous : [...previous, message])
      setBody('')
    })
  }
  return <section className="sub">
    <h3>{staff ? 'Customer conversation' : 'Messages with the print shop'}</h3>
    {record.intake_messages?.length > 0 && <details className="intake-history">
      <summary>Original intake conversation</summary>
      <Transcript messages={record.intake_messages} staff={staff} />
    </details>}
    {error && <p role="alert">{error}</p>}
    {!error && !messages.length && <p>No messages yet.</p>}
    <Transcript messages={messages} staff={staff} />
    {staff && ai && <div className="assistant">
      <div className="record-title"><h3>AI quote review</h3>
        <button className="quiet" disabled={busy} onClick={() => run(async () => {
          setReview(await request('/requests/' + record.id + '/ai-review', {}))
        })}>{review ? 'Review again' : 'Review this job'}</button></div>
      {review && <>
        <p dir="auto">{review.summary}</p>
        {review.checks.length > 0 && <ul className="ai-checks">{review.checks.map((check, index) => <li key={index} dir="auto">{check}</li>)}</ul>}
        <button className="quiet" disabled={busy || Boolean(body.trim())} onClick={() => setBody(review.customerReply)}>Use suggested reply</button>
      </>}
    </div>}
    <form className="stack" onSubmit={send}>
      <label>{staff ? 'Reply to customer' : 'Message the shop'}
        <textarea dir="auto" value={body} onChange={event => setBody(event.target.value)} maxLength={2000} required />
      </label>
      <button className="quiet" disabled={busy || !body.trim()}>Send message</button>
    </form>
  </section>
}
