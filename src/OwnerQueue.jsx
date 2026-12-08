import React from 'react'

export function jobAction(job, today) {
  if (!job.order) {
    if (!job.quote) return { text: 'Prepare quotation', priority: 1, owner: true }
    if (job.quote.expires_on < today) return { text: 'Renew expired quotation', priority: 2, owner: true }
    if (job.quote.email_status === 'failed') return { text: 'Retry quote email', priority: 2, owner: true }
    return { text: 'Waiting for quote acceptance', priority: 5 }
  }
  switch (job.order.status) {
    case 'Confirmed': {
      const proof = job.proofs?.at(-1)
      if (!proof) return { text: 'Upload production proof', priority: 1, owner: true }
      if (proof.decision === 'changes_requested') return { text: 'Revise production proof', priority: 0, owner: true }
      if (proof.decision === 'approved') return { text: 'Start production', priority: 1, owner: true }
      return { text: 'Waiting for proof approval', priority: 5 }
    }
    case 'In production': return { text: 'Mark ready when printing is complete', priority: 3, owner: true }
    case 'Ready': return { text: 'Confirm handover', priority: 3, owner: true }
    default: return { text: 'Completed', priority: 6 }
  }
}

export function OwnerQueue({ jobs, today, onOpen }) {
  const rows = jobs.map(job => ({ job, action: jobAction(job, today) }))
    .filter(({ action }) => action.owner)
    .sort((a, b) => {
      const due = entry => entry.job.deadline?.slice(0, 10) || '9999-12-31'
      return Number(due(b) <= today) - Number(due(a) <= today)
        || a.action.priority - b.action.priority || due(a).localeCompare(due(b))
    })

  return <section className="panel detail"><h2>Needs your attention</h2>
    {rows.length === 0 ? <p>You’re caught up. Open any job in the request queue to check its status.</p> :
      <ul className="owner-queue">{rows.map(({ job, action }) => <li key={job.id}>
        <button className="job" onClick={() => onOpen(job.id)}>
          <strong>{action.text}</strong>
          <span>{job.product} · {job.quantity} units{job.deadline && ' · Due ' + job.deadline.slice(0, 10)}</span>
        </button>
      </li>)}</ul>}
  </section>
}
