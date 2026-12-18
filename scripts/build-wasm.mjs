import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const options = { cwd: root, stdio: 'inherit' }
execFileSync('cargo', ['build', '--locked', '-p', 'kontur-core', '--lib', '--target-dir', 'target',
  '--target', 'wasm32-unknown-unknown', '--release'], options)
execFileSync('wasm-bindgen', ['--target', 'web', '--out-dir', 'src/generated',
  'target/wasm32-unknown-unknown/release/kontur_core.wasm'], options)
