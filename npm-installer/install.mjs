#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { assertNodeVersion } from './node-requirement.cjs'

const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
const checksums = {
  'darwin-arm64': 'e85bd16d236f1650a4c55a0fb8bd7d390b3ff1fd01b0ac8f14e0fbc7a4ba7715',
  'darwin-x64': '7aa317ba83e14928fa30643d9ee2322335ddd7f4836d711fc77ee4a20cf536ee',
  'win32-x64': 'f1148188b538e5e3a66df594501d81e3f35c4f0fbb8e7c981ce183d26b25fd52',
}

export function releaseTargets(releaseVersion = version) {
  const macArm = `voicemesh-claude-macos-arm64-${releaseVersion}`
  const macIntel = `voicemesh-claude-macos-x64-${releaseVersion}`
  const windows = 'voicemesh-claude-win-x64'
  const linux = `voicemesh-claude-linux-x64-${releaseVersion}`
  return {
    'darwin-arm64': { archive: `${macArm}.zip`, folder: macArm },
    'darwin-x64': { archive: `${macIntel}.zip`, folder: macIntel },
    'win32-x64': { archive: `${windows}-${releaseVersion}.zip`, folder: windows },
    'linux-x64': { archive: `${linux}.tar.gz`, folder: linux },
  }
}

export function releaseFor(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`
  const checksum = checksums[key]
  const target = releaseTargets()[key]
  if (!target || !checksum) throw new Error(`VoiceMesh does not have a prebuilt package for ${key}`)
  return { ...target, checksum, url: `https://github.com/hopetonp/claude-voice-mod/releases/download/v${version}/${target.archive}` }
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status ?? 'unknown'}`)
}

function powershellQuote(value) {
  return `'${value.replaceAll("'", "''")}'`
}

async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function install({ fetchImpl = fetch, resolveRelease = releaseFor } = {}) {
  // npm can run under an older Node even if its engines warning was ignored.
  assertNodeVersion()
  if (['darwin', 'linux'].includes(process.platform) && process.getuid() === 0) {
    throw new Error('Run npm as your desktop user, without sudo, so VoiceMesh installs for that user')
  }
  const release = resolveRelease()
  const status = message => console.error(`VoiceMesh: ${message}`)
  const temp = await mkdtemp(join(tmpdir(), 'voicemesh-npm-'))
  try {
    const archive = join(temp, release.archive)
    status(`Downloading ${version} for ${process.platform}-${process.arch}…`)
    const response = await fetchImpl(release.url, { signal: AbortSignal.timeout(300000) })
    if (!response.ok || !response.body) throw new Error(`Could not download VoiceMesh: HTTP ${response.status}`)
    let received = 0
    let nextReport = 1024 * 1024
    const total = Number(response.headers.get('content-length'))
    const progress = new Transform({ transform(chunk, _encoding, callback) {
      received += chunk.length
      if (received >= nextReport) {
        status(`Downloaded ${(received / 1048576).toFixed(1)}${total > 0 ? ` of ${(total / 1048576).toFixed(1)}` : ''} MB`)
        nextReport = received + 1024 * 1024
      }
      callback(null, chunk)
    } })
    await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(archive))
    status('Verifying SHA-256 checksum…')
    if (await sha256(archive) !== release.checksum) throw new Error('VoiceMesh package checksum does not match the published release')
    status('Checksum verified. Extracting package…')

    const unpacked = join(temp, 'unpacked')
    if (process.platform === 'darwin') run('ditto', ['-x', '-k', archive, unpacked])
    if (process.platform === 'win32') run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath ${powershellQuote(archive)} -DestinationPath ${powershellQuote(unpacked)}`])
    if (process.platform === 'linux') {
      await mkdir(unpacked)
      run('tar', ['-xzf', archive, '-C', unpacked])
    }
    const packageDir = join(unpacked, release.folder)
    const metadata = JSON.parse(await readFile(join(packageDir, 'release.json'), 'utf8'))
    if (metadata.version !== version || metadata.architecture !== process.arch) throw new Error('VoiceMesh package version or architecture does not match')

    status('Installing host and Claude Mods…')
    if (process.platform === 'darwin') run('sh', [join(packageDir, 'install.sh')])
    if (process.platform === 'win32') run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(packageDir, 'install.ps1'), '-NodePath', process.execPath])
    if (process.platform === 'linux') run('sh', [join(packageDir, 'install.sh'), process.execPath])
    status(`${version} installed. Restart Claude, then open Voice settings.`)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  // pnpm dlx can run both postinstall and the binary; install only from its binary.
  const shouldInstall = process.env.npm_lifecycle_event !== 'postinstall'
    || process.env.npm_config_user_agent?.startsWith('npm/')
  if (shouldInstall) {
    install().catch(error => { console.error(`VoiceMesh installation failed: ${error.message}`); process.exitCode = 1 })
  }
}
