// Builds dist/: the in-page script becomes a string inside the bundle, so attaching to a page
// never reads a file. Types come from tsc.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { chmodSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'

const injected = {
  name: 'injected',
  setup(b) {
    b.onResolve({ filter: /^injected:/ }, (args) => ({ path: args.path.slice(9), namespace: 'injected' }))
    b.onLoad({ filter: /.*/, namespace: 'injected' }, async (args) => {
      const out = await build({ entryPoints: [`src/page/${args.path}.ts`], bundle: true, minify: true, write: false, format: 'iife', globalName: '__bonkerModule', target: 'es2022' })
      return { contents: out.outputFiles[0].text, loader: 'text', watchFiles: [] }
    })
  },
}

if (!process.argv.includes('--fast')) rmSync('dist', { recursive: true, force: true })
await build({
  entryPoints: { index: 'src/index.ts', shim: 'src/shim.ts', cli: 'src/cli.ts', worker: 'src/runner/worker.ts', register: 'src/runner/register.ts' },
  outdir: 'dist', bundle: true, splitting: true, format: 'esm', platform: 'node', target: 'node22', plugins: [injected],
  define: { BONKER_VERSION: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) }, logLevel: 'warning', chunkNames: 'chunk-[hash]', external: ['esbuild'],
})
chmodSync('dist/cli.js', 0o755)
if (!process.argv.includes('--fast')) {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.json'], { stdio: 'inherit' })
}
