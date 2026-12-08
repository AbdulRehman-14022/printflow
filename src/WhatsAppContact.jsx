import React from 'react'

const configuredNumber = import.meta.env.VITE_WHATSAPP_NUMBER?.trim()
const liveNumber = /^\+[1-9]\d{7,14}$/.test(configuredNumber ?? '') ? configuredNumber : null
export const hasShopWhatsApp = Boolean(liveNumber)
const testNumber = '+1 (555) 629-1518'

export function WhatsAppContact({ staff = false }) {
  if (!liveNumber && !staff) return null
  return <div className="whatsapp-contact">
    <strong>{liveNumber ? 'Shop WhatsApp' : 'WhatsApp test number'}</strong>
    <span className="whatsapp-number">{liveNumber || testNumber}</span>
    {liveNumber ? <a className="quiet" href={'https://wa.me/' + liveNumber.slice(1)}
      target="_blank" rel="noopener noreferrer">Open WhatsApp ↗</a> :
      <p>Meta sandbox only. Connect a shop number to enable customer messaging.</p>}
  </div>
}
