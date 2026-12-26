// Builds dist/: the in-page script becomes a string inside the bundle, so attaching to a page
// never reads a file. Types come from tsc.
import { build } from 'esbuild'
import { execFileSync, spawnSync } from 'node:child_process'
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

// The starter, for all four systems when Zig is here, which compiles for each of them on any of them. The
// compiler of this machine is enough to work on it, but a release needs all four.
//   uv tool install ziglang && ZIG="python-zig" pnpm build     or any other way to have `zig`
const compile = (command, name, target = []) => spawnSync(command[0], [...command.slice(1), ...target, '-Os', '-Wall', '-Wextra', '-s', '-o', `dist/bonker-${name}`, 'starter/bonker.c'], { stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' })
if (process.platform !== 'win32') {
  const zig = [...(process.env.ZIG ?? 'zig').split(' '), 'cc']
  const all = { 'linux-x64': 'x86_64-linux-musl', 'linux-arm64': 'aarch64-linux-musl', 'darwin-x64': 'x86_64-macos', 'darwin-arm64': 'aarch64-macos' }
  const release = process.argv.includes('--release')
  if (release || (process.env.ZIG && !process.argv.includes('--fast'))) {
    for (const [name, target] of Object.entries(all)) { const { status, stderr, error } = compile(zig, name, ['-target', target]); if (status !== 0) throw new Error(`The starter for ${name} did not compile: ${error?.message ?? stderr}`) }
  } else if (compile(['cc'], `${process.platform}-${process.arch}`).status !== 0) console.warn('no C compiler here, so `bonker` starts through Node')
}
if (!process.argv.includes('--fast')) {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.json'], { stdio: 'inherit' })
}
