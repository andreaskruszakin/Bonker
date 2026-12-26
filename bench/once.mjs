// One job in one fresh process: node bench/once.mjs <bonker|playwright> <chromium|webkit|firefox> <flow> <folder>
// Prints the CPU and peak memory of its own cgroup, so run it through bench/jobs.mjs.
import { readFileSync } from 'node:fs'
import { flows } from './flows.mjs'

const [, , tool, engine, flow, folder] = process.argv
const lib = await import(tool === 'bonker' ? '../dist/index.js' : '@playwright/test')
// BROWSER is the same browser file for both tools.
const browser = await lib[engine].launch({ executablePath: process.env.BROWSER })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })
await flows[flow](page, lib.expect, (name) => page.screenshot({ path: `${folder}/${name}.png`, animations: 'disabled' }))
await browser.close()
const group = `/sys/fs/cgroup${readFileSync('/proc/self/cgroup', 'utf8').trim().split('::')[1]}`
const cpu = Number(/usage_usec (\d+)/.exec(readFileSync(`${group}/cpu.stat`, 'utf8'))[1]) / 1000
const memory = Number(readFileSync(`${group}/memory.peak`, 'utf8')) / 2 ** 20
console.log(JSON.stringify({ cpu, memory }))
