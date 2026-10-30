// A tiny static server for the CSP check (e2e/csp.spec.ts): it serves the production build
// (frontend/dist) with exactly the headers vercel.json gives the deployed site, so a Content
// Security Policy that would break the app on Vercel breaks here first. Run by Playwright.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = 4174
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'))
// The headers from the rule that covers every path ("/(.*)").
const headers = Object.fromEntries(
  vercel.headers.find((rule) => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]),
)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '')
  let file = join(root, path)
  if (!file.startsWith(root) || !extname(file)) file = join(root, 'index.html') // the single page
  try {
    const body = await readFile(file)
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404, headers)
    res.end('Not found')
  }
}).listen(PORT, () => console.log(`CSP check server on http://localhost:${PORT}`))
