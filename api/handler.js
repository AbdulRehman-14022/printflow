import app from '../server/index.js'

export default function handler(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const route = url.searchParams.get('__printflow_path')
  if (url.pathname === '/api/handler' && route !== null) {
    url.searchParams.delete('__printflow_path')
    req.url = '/api/' + route + url.search
  }
  return app(req, res)
}
