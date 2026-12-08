import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { install, releaseFor, releaseTargets } from '../npm-installer/install.mjs'

test('download progress is visible and checksum failure never claims installation succeeded', async () => {
  const originalError = console.error
  const messages = []
  try {
    console.error = value => messages.push(value)
    await assert.rejects(install({
      fetchImpl: async () => new Response(Buffer.alloc(1100000), { headers: { 'Content-Length': '1100000' } }),
      resolveRelease: () => releaseFor('win32', 'x64'),
    }), /checksum does not match/)
    assert.match(messages.join('\n'), /Downloading.*Downloaded.*Verifying/s)
    assert.doesNotMatch(messages.join('\n'), /Checksum verified|installed\. Restart/)
  } finally {
    console.error = originalError
  }
})

test('Ubuntu x64 checks the tarball, extracts the versioned folder and invokes the shell installer', {
  skip: process.platform !== 'linux' || process.arch !== 'x64' || process.getuid() === 0,
}, async () => {
  const { version } = JSON.parse(await readFile(new URL('../npm-installer/package.json', import.meta.url), 'utf8'))
  const target = releaseTargets(version)['linux-x64']
  assert.equal(target.archive, `voicemesh-claude-linux-x64-${version}.tar.gz`)
  const temp = await mkdtemp(join(tmpdir(), 'voicemesh-linux-test-'))
  try {
    const folder = join(temp, target.folder)
    const report = join(temp, 'node-used')
    await mkdir(folder)
    await writeFile(join(folder, 'release.json'), JSON.stringify({ version, architecture: 'x64' }))
    await writeFile(join(folder, 'install.sh'), `printf '%s' "$1" > ${JSON.stringify(report)}\n`)
    const archive = join(temp, target.archive)
    execFileSync('tar', ['-czf', archive, '-C', temp, target.folder])
    const contents = await readFile(archive)
    await install({
      fetchImpl: async () => new Response(contents),
      resolveRelease: () => ({
        ...target, url: 'https://example.invalid/package',
        checksum: createHash('sha256').update(contents).digest('hex'),
      }),
    })
    assert.equal(await readFile(report, 'utf8'), process.execPath)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})
