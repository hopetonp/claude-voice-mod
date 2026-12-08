import { execFileSync } from 'node:child_process'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stageReleaseApp } from './stage-release-app.js'
import { assertNodeVersion, minimumNodeVersion } from '../npm-installer/node-requirement.cjs'

if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Build this release on Linux x64')
assertNodeVersion()

const root = fileURLToPath(new URL('..', import.meta.url))
const { version } = JSON.parse(await readFile(join(root, '.claude-plugin', 'plugin.json'), 'utf8'))
const name = `voicemesh-claude-linux-x64-${version}`
const output = resolve(root, 'release', name)
const settings = 'settings-window/src-tauri/target/release/voicemesh-settings-window'
const archive = `${output}.tar.gz`

if (existsSync(output) || existsSync(archive)) throw new Error(`Release output already exists: ${output}`)
for (const path of [settings, '.plugin-build', 'dist', 'dist-setup']) {
  if (!existsSync(join(root, path))) throw new Error(`Missing build artifact: ${path}`)
}

await stageReleaseApp(join(output, 'app'))
const packagedSettings = join(output, 'app', settings)
await mkdir(dirname(packagedSettings), { recursive: true })
await cp(join(root, settings), packagedSettings)
execFileSync('strip', ['--strip-unneeded', packagedSettings])
await cp(join(root, '.plugin-build'), join(output, 'plugin-marketplace'), { recursive: true })
for (const name of ['install.sh', 'uninstall.sh', 'voicemesh-claude-host.service']) {
  await cp(join(root, 'linux', name), join(output, name))
}
await writeFile(join(output, 'release.json'), JSON.stringify({
  version, architecture: process.arch, requiredNodeVersion: minimumNodeVersion,
}, null, 2) + '\n')
execFileSync('tar', ['-czf', archive, '-C', dirname(output), basename(output)], { stdio: 'inherit' })
console.log(`Linux x64 package: ${archive}`)
