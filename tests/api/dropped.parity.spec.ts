// What a test meets when it moves on before a page has loaded: requests the page drops, and a history that is a moment behind.
import { createServer, type Server } from 'node:http'
import { expect, test } from '@playwright/test'

let server: Server
let base = ''
const many = (count: number, make: (at: number) => string) => Array.from({ length: count }, (_, at) => make(at)).join('')
const types: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const [, name, type = ''] = /^\/([\w-]*)\.?(\w*)/.exec(request.url!)!
    const other = name === 'next' ? 'first' : 'next'
    response.writeHead(200, { 'content-type': types[type] ?? 'text/html' })
    if (type === 'js') response.end(/\d-\d/.test(name!) ? '' : `${many(6, (at) => `import '/${name}-${at}.js';`)}fetch('/${name}.svg')`)
    else if (type === 'css') response.end(`body { background: url(/${name}.svg) }`)
    else if (type === 'svg') response.end('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')
    else response.end(`<h1>${name === 'next' ? 'Next' : 'First'}</h1><a href="/${other}">Go</a>${many(3, (at) => `<link rel="stylesheet" href="/${name}-${at}.css">`)}${many(8, (at) => `<link rel="modulepreload" href="/${name}-${at}.js"><img src="/${name}-${at}.svg"><script type="module" src="/${name}-${at}.js"></script>`)}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/first`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

test('a page that moves on may drop requests while a route is on', async ({ page }) => {
  await page.route('https://elsewhere.test/**', (route) => route.abort())
  await page.goto(base)
  for (let round = 0; round < 20; round++) {
    await page.locator('a').click()
    await expect(page.locator('h1')).toHaveText(round % 2 ? 'First' : 'Next')
  }
})

test('goBack goes one page back as soon as the address is there', async ({ page }) => {
  await page.goto(base)
  for (let round = 0; round < 10; round++) {
    await page.getByRole('link', { name: 'Go' }).click()
    await expect(page).toHaveURL(/next$/)
    await page.goBack()
    expect(page.url(), `round ${round}`).toBe(base)
  }
})
