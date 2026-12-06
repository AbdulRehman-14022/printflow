import React, { useEffect, useState } from 'react'

export function ShopRates({ request, busy, run }) {
  const [rates, setRates] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    request('/rates').then(rows => {
      if (active) { setRates(rows); setLoaded(true) }
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [request])
  function save(event, product) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    void run(async () => {
      await request('/rates', {
        product,
        unitPaisa: Math.round(Number(values.get('unit')) * 100),
        setupPkr: Number(values.get('setup')),
        minimumQuantity: Number(values.get('minimum'))
      })
      setRates(await request('/rates'))
    })
  }
  return <section className="panel detail">
    <h2>Shop pricing</h2>
    <p>Set a base rate for each product. Staff can account for material, finishing, taxes, and delivery when they prepare the final quote.</p>
    {error && <p role="alert">Shop rates could not be loaded.</p>}
    {!loaded && !error && <p role="status">Loading shop rates…</p>}
    {loaded && ['Custom boxes', 'Paper bags'].map(product => {
      const rate = rates.find(row => row.product === product)
      return <form className="stack sub" key={product + (rate ? '-saved' : '')} onSubmit={event => save(event, product)}>
        <h3>{product}</h3>
        <div className="fields">
          <label>Base price per unit (PKR)<input name="unit" type="number" min=".01" max="100000" step=".01"
            defaultValue={rate && rate.unit_paisa / 100} required /></label>
          <label>Setup charge (PKR)<input name="setup" type="number" min="0" max="10000000"
            defaultValue={rate?.setup_pkr ?? 0} required /></label>
          <label>Minimum quantity<input name="minimum" type="number" min="1" max="1000000"
            defaultValue={rate?.minimum_quantity ?? 1} required /></label>
        </div>
        <button className="quiet" disabled={busy}>Save {product.toLowerCase()} rate</button>
      </form>
    })}
  </section>
}
