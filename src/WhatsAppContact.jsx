import React from 'react'

const configuredNumber = import.meta.env.VITE_WHATSAPP_NUMBER?.trim()
const liveNumber = /^\+[1-9]\d{7,14}$/.test(configuredNumber ?? '') ? configuredNumber : null
const testNumber = '+1 (555) 629-1518'

export function WhatsAppContact() {
  return <div className="whatsapp-contact">
    <strong>{liveNumber ? 'Shop WhatsApp' : 'WhatsApp test number'}</strong>
    <span className="whatsapp-number">{liveNumber || testNumber}</span>
    {liveNumber ? <a className="quiet" href={'https://wa.me/' + liveNumber.slice(1)}
      target="_blank" rel="noopener noreferrer">Open WhatsApp ↗</a> :
      <p>Meta sandbox only. Customer messaging is unavailable. Start a quote in PrintFlow.</p>}
  </div>
}
