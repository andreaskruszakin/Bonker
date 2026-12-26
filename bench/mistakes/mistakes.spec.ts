// Twelve tests that are wrong the way tests usually are: the page moved on, or the author misremembered
// it. Every one fails in both tools. What counts is how long that takes and whether the error helps.
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.setContent(`<!doctype html><title>Settings</title>
    <style>.veil { position: fixed; inset: auto 0 0 0; height: 80px; background: #0008 } .low { position: fixed; bottom: 20px }</style>
    <h1>Account settings</h1>
    <nav><a href="#plans">Plans and billing</a></nav>
    <label>Full name <input name="name"></label>
    <input placeholder="Email address" data-testid="email-field">
    <button class="btn-primary">Save</button>
    <button disabled>Delete account</button>
    <ul><li>Alex</li><li>Sam</li></ul>
    <iframe srcdoc="<button>Pay now</button>"></iframe>
    <button class="low">Export</button><div class="veil"></div>
    <p role="status">Saved 2 minutes ago</p>`)
})

test('a button whose label got shorter', async ({ page }) => { await page.getByRole('button', { name: 'Save changes' }).click() })
test('a link taken for a button', async ({ page }) => { await page.getByRole('button', { name: 'Plans and billing' }).click() })
test('a label that was reworded', async ({ page }) => { await page.getByLabel('Your name').fill('Alex') })
test('a placeholder taken for a label', async ({ page }) => { await page.getByLabel('Email address').fill('alex@example.com') })
test('a test id that was renamed', async ({ page }) => { await page.getByTestId('email-input').fill('alex@example.com') })
test('a class that was renamed', async ({ page }) => { await page.locator('.button-primary').click() })
test('a button inside a frame', async ({ page }) => { await page.getByRole('button', { name: 'Pay now' }).click() })
test('a button that is disabled', async ({ page }) => { await page.getByRole('button', { name: 'Delete account' }).click() })
test('a button under something else', async ({ page }) => { await page.getByRole('button', { name: 'Export' }).click() })
test('a heading that was reworded', async ({ page }) => { await expect(page.getByRole('heading', { name: 'Profile settings' })).toBeVisible() })
test('a text that says something else', async ({ page }) => { await expect(page.getByRole('status')).toHaveText('Saved') })
test('a list with another length', async ({ page }) => { await expect(page.getByRole('listitem')).toHaveCount(3) })
