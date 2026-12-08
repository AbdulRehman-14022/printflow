import React, { useEffect, useState } from 'react'
import { Transcript } from './Conversation.jsx'
import { WhatsAppContact } from './WhatsAppContact.jsx'

export function WhatsAppInbox({ connected, busy, request, run, refreshKey }) {
  const [contacts, setContacts] = useState([])
  const [phone, setPhone] = useState('')
  const [messages, setMessages] = useState([])
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const path = '/whatsapp/' + phone
  useEffect(() => {
    if (!connected) return
    let active = true
    request('/whatsapp').then(rows => { if (active) setContacts(rows) })
      .catch(() => { if (active) setError('Could not load the WhatsApp inbox. Use Refresh to try again.') })
    return () => { active = false }
  }, [connected, refreshKey, request])
  useEffect(() => {
    if (!connected || !phone) return
    let active = true
    request(path).then(rows => { if (active) { setMessages(rows); setError('') } })
      .catch(() => { if (active) setError('Could not load this conversation. Use Refresh to try again.') })
    return () => { active = false }
  }, [connected, phone, path, refreshKey, request])
  function reply(event) {
    event.preventDefault()
    void run(async () => {
      await request(path, { body })
      setBody('')
      setMessages(await request(path))
    })
  }
  return <section className="panel detail">
    <h2>WhatsApp inbox</h2>
    <WhatsAppContact staff />
    {!connected && <p>The WhatsApp webhook is currently unavailable.</p>}
    {error && <p role="alert">{error}</p>}
    {connected && !contacts.length && <p>Incoming text messages from the shop’s connected number will appear here.</p>}
    {contacts.length > 0 && <label>Conversation
      <select value={phone} onChange={event => {
        setPhone(event.target.value); setMessages([]); setBody(''); setError('')
      }} disabled={busy}>
        <option value="">Select a conversation</option>
        {contacts.map(contact => <option key={contact.phone} value={contact.phone}>+{contact.phone}</option>)}
      </select>
    </label>}
    {phone && <>
      <Transcript messages={messages} staff />
      <form className="stack" onSubmit={reply}>
        <label>Reply on WhatsApp<textarea dir="auto" maxLength={2000} value={body}
          onChange={event => setBody(event.target.value)} required /></label>
        <button className="primary" disabled={busy || !body.trim()}>Send on WhatsApp</button>
      </form>
    </>}
  </section>
}
