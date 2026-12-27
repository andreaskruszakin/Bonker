// The same movement, filmed by every tool in our tests that can record a video. Chromium only, because
// Puppeteer and agent-browser film nothing else.
//   npm i --prefix bench/films && node bench/films/films.mjs [rounds]     needs FFmpeg
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { loadavg, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import * as bonker from '../../dist/index.js'
import { edges, html, score, size } from '../moving.mjs'

const rounds = Number(process.argv[2] ?? 5)
const require = createRequire(import.meta.url)
const playwright = require('@playwright/test')
const flashwright = require('flashwright')
const file = fileURLToPath(new URL('films.jsonl', import.meta.url))
const chrome = playwright.chromium.executablePath()
const nap = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const recorded = (lib, fps) => async (folder) => {
  const browser = await lib.chromium.launch()
  const owner = await browser.newContext({ viewport: size, recordVideo: { dir: folder, size, fps } })
  const page = await owner.newPage()
  await page.setContent(html)
  await nap(300)
  await page.getByRole('button').click()
  await nap(900)
  await owner.close()
  const path = await page.video().path()
  await browser.close()
  return path
}
const screencast = (fps) => async (folder) => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: size })
  const page = await browser.newPage()
  await page.setContent(html)
  const path = `${folder}/film.webm`
  const film = await page.screencast({ path, fps })
  await nap(300)
  await page.click('button')
  await nap(900)
  await film.stop()
  await browser.close()
  return path
}
const cli = fileURLToPath(new URL('node_modules/.bin/agent-browser', import.meta.url))
const agent = (...args) => {
  const { status, stdout, stderr } = spawnSync(cli, ['--session', 'films', ...args], { encoding: 'utf8' })
  if (status) throw new Error(`agent-browser ${args.join(' ')}: ${stdout}${stderr}`)
}
const record = (fps) => async (folder) => {
  writeFileSync(`${folder}/box.html`, html)
  agent('--executable-path', chrome, '--args', '--no-sandbox', 'open', `file://${folder}/box.html`)
  agent('set', 'viewport', String(size.width), String(size.height))
  agent('record', 'start', `${folder}/film.mp4`, '--fps', String(fps))
  await nap(300)
  agent('click', 'button')
  await nap(900)
  agent('record', 'stop')
  agent('close')
  return `${folder}/film.mp4`
}
const film = async (folder) => {
  const browser = await bonker.chromium.launch()
  const page = await (await browser.newContext({ viewport: size })).newPage()
  await page.setContent(html)
  const path = `${folder}/film.mp4`
  await page.film({ path, duration: 1200, fps: 60, actions: [{ at: 300, run: () => page.getByRole('button').click() }] })
  await browser.close()
  return path
}
const ways = {
  'bonker, 60 fps': film,
  'playwright, 25 fps': recorded(playwright),
  'playwright, 60 fps': recorded(playwright, 60),
  'flashwright, 25 fps': recorded(flashwright),
  'flashwright, 60 fps': recorded(flashwright, 60),
  'puppeteer, 30 fps': screencast(30),
  'puppeteer, 60 fps': screencast(60),
  'agent-browser, 30 fps': record(30),
  'agent-browser, 60 fps': record(60),
}
rmSync(file, { force: true })
const rows = []
for (let round = 0; round < rounds; round++) for (const [way, run] of Object.entries(ways)) {
  const folder = mkdtempSync(`${tmpdir()}/bonker-films-`)
  const samples = edges(await run(folder))
  rmSync(folder, { recursive: true })
  // Every tool gets the start that makes it look best, Bonker included.
  const row = { way, round, ...score(samples), load: Math.round(loadavg()[0]) }
  rows.push(row)
  console.error(JSON.stringify(row))
  appendFileSync(file, `${JSON.stringify(row)}\n`)
}
console.log('| Recording | px off, usually | Worst | Places seen, of 19 at 60 fps |\n| --- | --- | --- | --- |')
for (const way of Object.keys(ways)) {
  const px = rows.filter((row) => row.way === way).map((row) => row.px).sort((a, b) => a - b)
  const seen = rows.filter((row) => row.way === way).map((row) => row.positions).sort((a, b) => a - b)
  console.log(`| ${way} | ${px[px.length >> 1]} | ${px.at(-1)} | ${seen[seen.length >> 1]} |`)
}
