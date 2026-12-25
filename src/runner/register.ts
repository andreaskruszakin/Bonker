// `node --import bonker/register script.mjs` runs a script written for Playwright on Bonker.
import { installLoader } from './loader.ts'

installLoader(new URL('./shim.js', import.meta.url).href)
