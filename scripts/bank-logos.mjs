// node scripts/bank-logos.mjs: saves every bank's logo in KH_BANKS (app/utils/khqr.ts) to public/banks/<id>.png
//
// Needs the app running (it asks the app's own /api/logo for each bank's site icon) and macOS, whose `sips`
// turns .ico and other formats into a 64px PNG. BASE picks the server: BASE=https://localhost:3000 for dev:lan.
// Logos already saved are skipped, so a re-run only fetches the missing ones; FORCE=1 fetches them all.
// Re-run it when a bank is added or changes its logo, then commit public/banks.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KH_BANKS } from '../app/utils/khqr.ts'

const BASE = process.env.BASE || 'http://localhost:3000'
const OUT = new URL('../public/banks/', import.meta.url).pathname
const tmp = mkdtempSync(join(tmpdir(), 'bank-logos-'))
mkdirSync(OUT, { recursive: true })

const failed = []
for (const b of KH_BANKS) {
  if (!b.domain) continue
  if (!process.env.FORCE && existsSync(join(OUT, `${b.id}.png`))) continue
  try {
    const res = await fetch(`${BASE}/api/logo?domain=${encodeURIComponent(b.domain)}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const raw = join(tmp, b.id)
    writeFileSync(raw, new Uint8Array(await res.arrayBuffer()))
    const out = join(OUT, `${b.id}.png`)
    execFileSync('sips', ['-s', 'format', 'png', '-Z', '64', raw, '--out', out], { stdio: 'ignore' })
    const size = statSync(out).size
    // Google's stand-in globe for a site it doesn't know is tiny; worth a look by hand
    console.log(`${size < 1200 ? '?' : ' '} public/banks/${b.id}.png  ${size} B  ${b.domain}`)
  } catch (e) {
    failed.push(`${b.id} (${b.domain}): ${e.message}`)
  }
}
rmSync(tmp, { recursive: true })
if (failed.length) console.log(`\nNo logo for:\n  ${failed.join('\n  ')}`)
