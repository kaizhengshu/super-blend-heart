import test from 'node:test'
import assert from 'node:assert/strict'
import { once, EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Each fixture shares one real managed module between the console-style URL,
// the scheduler's relative import and a provider. Replace only process/OS
// boundaries in the private copy. Even an erroneous restart cannot launch a
// binary, terminate a listener, or send credentials to an existing service.
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'bh-managed-test-'))
  const servers = []
  t.after(() => {
    for (const server of servers) {
      server.closeAllConnections()
      server.close()
    }
    rmSync(root, { recursive: true, force: true })
  })
  function save(file, source) {
    const dst = join(root, file)
    mkdirSync(dirname(dst), { recursive: true })
    writeFileSync(dst, source)
    return pathToFileURL(dst).href
  }
  const folder = 'tools/bh-batch-runner/'
  const source = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
  save('package.json', '{"type":"module"}')
  const fake = await import(
    save(
      folder + 'stub.mjs',
      `
    export const runtime = { env:{}, platform:'win32', on(){}, kill(){throw new Error('no pid')} }
    export const stub={ports:new Set(), commands:[]}
    export function spawnSync(command){stub.commands.push(command);return {stdout:''}}
    export function spawn(...args){return stub.spawn(...args)}
    export function prepareOpencodeEnvironment(){return {}}
    export function localFetch(url,opts){
      const u=new URL(url)
      if(u.hostname!=='127.0.0.1'||!stub.ports.has(+u.port))throw Error('fixture only')
      return fetch(url,opts)
    }
  `,
    )
  )
  const managedFile = folder + 'opencode-managed-lib.mjs'
  const managedCode = source(managedFile)
    .replace('"node:child_process"', '"./stub.mjs"')
    .replace('"../../.opencode/lib/bh-opencode-environment-lib.js"', '"./stub.mjs"')
  assert.doesNotMatch(
    managedCode,
    /from\s+["'](?:node:)?child_process["']|from\s+["'][^"']*bh-opencode-environment-lib/u,
  )
  const managedUrl = save(managedFile, 'import {runtime as process} from "./stub.mjs"\n' + managedCode)
  save(folder + 'opencode-message-lib.mjs', source(folder + 'opencode-message-lib.mjs'))
  const probeFile = folder + 'opencode-probe-lib.mjs'
  const probe = await import(
    save(
      probeFile,
      'import {runtime as process,localFetch as fetch} from "./stub.mjs"\n' + source(probeFile),
    )
  )
  const configFile = '.opencode/lib/bh-batch-runner-config-lib.js'
  save('.opencode/lib/bh-pack-mount-lib.js', 'export function parsePackYaml(){return {}}')
  const gate = await import(
    save(
      configFile,
      'import {runtime as process} from "../../tools/bh-batch-runner/stub.mjs"\n' + source(configFile),
    )
  )
  const provider = await import(
    save(
      'tools/bh-console-api/workflows/probe.mjs',
      'export {getManagedOpencodeState} from "../../bh-batch-runner/opencode-managed-lib.mjs"',
    )
  )
  const manager = await import(managedUrl)
  assert.equal(provider.getManagedOpencodeState, manager.getManagedOpencodeState)
  const state = {
    commands: fake.stub.commands,
    health: 200,
    model: 200,
    version: '1',
    checks: 0,
    spawns: 0,
    stops: 0,
    reply: { info: { role: 'assistant' }, parts: [{ type: 'text', text: 'OK' }] },
  }
  function listen(port) {
    const server = createServer(async (req, res) => {
      req.resume()
      res.setHeader('content-type', 'application/json')
      if (req.method === 'GET') {
        await state.onHealth?.()
        res.statusCode = state.health
        return res.end(JSON.stringify({ healthy: state.health === 200, version: state.version }))
      }
      const prefix = state.apiOnly ? '/api' : ''
      if (req.url === prefix + '/session') return res.end('{"id":"probe"}')
      if (req.url !== prefix + '/session/probe/message') {
        res.statusCode = 404
        return res.end('{}')
      }
      state.checks++
      await state.onMessage?.()
      res.statusCode = state.model
      res.end(JSON.stringify(state.reply))
    })
    servers.push(server)
    server.listen(port, '127.0.0.1', () => fake.stub.ports.add(server.address().port))
    return server
  }
  fake.stub.spawn = (_command, _args, options) => {
    const pid = 1000 + state.spawns++
    const server = listen(+new URL(options.env.BH_OPENCODE_SERVER_URL).port)
    const child = Object.assign(new EventEmitter(), {
      pid,
      kill() {
        state.stops++
        server.closeAllConnections()
        server.close()
        child.signalCode = 'SIGTERM'
        setImmediate(() => child.emit('exit', null, 'SIGTERM'))
      },
    })
    state.child = child
    return child
  }
  const server = listen(0)
  await once(server, 'listening')
  const port = server.address().port
  save('control/batch/opencode-link.json', JSON.stringify({ enabled: true, lastPort: port }))
  const disconnect = () => {
    fake.stub.ports.delete(port)
    server.closeAllConnections()
    server.close()
  }
  return { root, manager, provider, gate, probe, state, disconnect, url: 'http://127.0.0.1:' + port }
}

function hold() {
  let entered, release
  const ready = new Promise((resolve) => (entered = resolve))
  const pending = new Promise((resolve) => (release = resolve))
  return {
    ready,
    release,
    run: () => {
      entered()
      return pending
    },
  }
}

test('首次接管也必须验模型，普通调度与工作流共享门禁，模型不可用时保留宿主', async (t) => {
  const { root, manager, provider, gate, state, url } = await fixture(t)
  state.model = 503
  const first = await gate.checkBatchRunnerGate(root)
  assert.equal(first.allowed, false)
  assert.equal(first.opencode.hostReady, true)
  assert.equal(first.opencode.modelVerified, false)
  const current = provider.getManagedOpencodeState()
  assert.equal(current.url, url)
  assert.equal(current.status, 'down')
  assert.equal(current.modelVerified, false)
  assert.equal(current.hostReady, true)
  await manager.ensureManagedOpencode(root)
  assert.equal(manager.canAutoOpenManagedOpencode(root), false)
  assert.equal((await gate.openOpencodeForRun(root)).ok, false)
  assert.equal(state.spawns, 0)
  assert.equal(state.checks, 1)
})

test('健康检查合并慢回复，临时 HTTP 不可用不重复启动，恢复后重新核验模型', async (t) => {
  const { root, manager, provider, gate, state, url } = await fixture(t)
  assert.equal((await manager.ensureManagedOpencode(root)).ok, true)
  assert.equal(provider.getManagedOpencodeState().modelVerified, false)
  const wait = hold()
  state.onMessage = wait.run
  const checks = Promise.all([gate.checkBatchRunnerGate(root), gate.checkBatchRunnerGate(root)])
  await wait.ready
  assert.equal(manager.canAutoOpenManagedOpencode(root), false)
  wait.release()
  assert.ok((await checks).every((it) => it.allowed))
  assert.equal(state.checks, 1)
  assert.equal(provider.getManagedOpencodeState().modelVerified, true)
  state.health = 503
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, false)
  assert.equal(provider.getManagedOpencodeState().modelVerified, false)
  assert.equal(manager.getManagedOpencodeUrl(), url)
  assert.equal(manager.canAutoOpenManagedOpencode(root), false)
  state.health = 200
  state.model = 503
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, false)
  assert.equal(state.checks, 2)
  assert.equal(state.spawns, 0)
})

for (const entry of ['probeManagedOpencode', 'ensureManagedOpencode']) {
  test(entry + ' 接管中用户关闭，迟到的结果不得改写状态或另开进程', async (t) => {
    const { root, manager, state } = await fixture(t)
    const wait = hold()
    state.onHealth = wait.run
    const pending = manager[entry](root)
    await wait.ready
    await manager.stopManagedOpencode({ root })
    wait.release()
    assert.equal((await pending).ok, false)
    assert.equal(manager.getManagedOpencodeUrl(), null)
    assert.equal(manager.readOpencodeLinkState(root).enabled, false)
    assert.equal(state.spawns, 0)
    assert.equal(state.checks, 0)
  })
}

test('主动关闭后空闲探测保持关闭，普通任务到点仍可按既有策略单次唤醒', async (t) => {
  const { root, manager, gate, provider, state } = await fixture(t)
  await manager.ensureManagedOpencode(root)
  const wait = hold()
  state.onMessage = wait.run
  const pending = gate.checkBatchRunnerGate(root)
  await wait.ready
  await manager.stopManagedOpencode({ root })
  wait.release()
  assert.equal((await pending).allowed, false)
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, false)
  assert.equal(manager.getManagedOpencodeUrl(), null)
  assert.equal(state.spawns, 0)
  assert.equal((await gate.openOpencodeForRun(root)).ok, true)
  assert.equal(provider.getManagedOpencodeState().modelVerified, true)
  assert.equal(state.spawns, 1)
  assert.equal(state.stops, 0)
})

test('接口返回 HTTP 200 的报错、空对象或仅工具调用都不能通过模型验证', async (t) => {
  const { probe, state, url } = await fixture(t)
  const check = () => probe.probeOpencodeHttp(url, { verifyModel: true })
  for (const reply of [
    {
      info: { role: 'assistant', error: { name: 'APIError' } },
      parts: [{ type: 'text', text: 'error' }],
    },
    {},
    { parts: [{ type: 'tool' }] },
    { role: 'user', text: 'OK' },
  ]) {
    state.reply = reply
    const result = await check()
    assert.equal(result.ok, false)
    assert.equal(result.hostReady, true)
  }
  state.reply = { data: { info: { role: 'assistant' }, parts: [{ type: 'text', text: 'OK' }] } }
  assert.equal((await check()).modelVerified, true)
})

test('健康请求延迟时关闭，取消尚未发送的模型检查', async (t) => {
  const { root, manager, state } = await fixture(t)
  await manager.ensureManagedOpencode(root)
  const wait = hold()
  state.onHealth = wait.run
  const pending = manager.probeManagedOpencode(root)
  await wait.ready
  await manager.stopManagedOpencode({ root })
  wait.release()
  assert.equal((await pending).ok, false)
  assert.equal(state.checks, 0)
  assert.equal(manager.getManagedOpencodeState().modelVerified, false)
})

test('并发显式唤醒只拉起一次，子进程退出后下次探测自愈并重新验证模型', async (t) => {
  const { root, manager, gate, state } = await fixture(t)
  await Promise.all([manager.restartManagedOpencode(root), manager.restartManagedOpencode(root)])
  assert.equal(state.spawns, 1)
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, true)
  assert.equal(state.checks, 1)
  const exit = once(state.child, 'exit')
  state.child.kill()
  await exit
  assert.equal(manager.getManagedOpencodeState().modelVerified, false)
  assert.equal(manager.getManagedOpencodeUrl(), null)
  state.model = 503
  const result = await Promise.all([gate.checkBatchRunnerGate(root), gate.checkBatchRunnerGate(root)])
  assert.ok(result.every((it) => !it.allowed))
  assert.equal(state.spawns, 2)
  assert.equal(state.checks, 2)
  assert.equal(state.stops, 1)
})

test('模型超时保留宿主，无需等到缓存到期即可识别新版本', async (t) => {
  const { root, manager, state } = await fixture(t)
  await manager.ensureManagedOpencode(root)
  const wait = hold()
  state.onMessage = wait.run
  const result = await manager.probeManagedOpencode(root, { startupTimeoutMs: 900 })
  wait.release()
  assert.equal(result.ok, false)
  assert.equal(result.hostReady, true)
  assert.equal(manager.canAutoOpenManagedOpencode(root), false)
  assert.equal((await manager.probeManagedOpencode(root)).ok, false)
  assert.equal(state.checks, 1)
  state.version = '2'
  assert.equal((await manager.probeManagedOpencode(root)).ok, true)
  const verified = manager.getManagedOpencodeState().modelCheckedAt
  assert.ok(verified > 0)
  assert.equal((await manager.probeManagedOpencode(root)).modelCheckedAt, verified)
  assert.equal(state.checks, 2)
  assert.equal(state.spawns, 0)
})

test('并发接管时旧健康结果不能覆盖已通过的模型验证', async (t) => {
  const { root, manager, gate, state } = await fixture(t)
  const wait = hold()
  state.onHealth = wait.run
  const pending = gate.checkBatchRunnerGate(root)
  await wait.ready
  state.onHealth = null
  await manager.ensureManagedOpencode(root)
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, true)
  wait.release()
  assert.equal((await pending).allowed, true)
  assert.equal(manager.getManagedOpencodeState().modelVerified, true)
  assert.equal(state.spawns, 0)
  assert.equal(state.checks, 1)
})

test('旧版 /api/session 入口创建的检测会话沿同一路径发送', async (t) => {
  const { root, gate, state } = await fixture(t)
  state.apiOnly = true
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, true)
  assert.equal(state.checks, 1)
})

test('上次端口首次探测返回 503，不拉起第二个实例也不认领或终止未知监听进程', async (t) => {
  const { root, manager, gate, state } = await fixture(t)
  state.health = 503
  assert.equal((await manager.ensureManagedOpencode(root)).ok, false)
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, false)
  assert.equal(manager.getManagedOpencodeState().owned, false)
  assert.equal(manager.canAutoOpenManagedOpencode(root), false)
  await manager.stopManagedOpencode({ root })
  assert.equal(state.checks, 0)
  assert.equal(state.spawns, 0)
  assert.deepEqual(state.commands, [])
})

test('只复核现有连接时不唤醒消失的宿主，普通任务仍可按既有策略恢复', async (t) => {
  const { root, manager, gate, state, disconnect } = await fixture(t)
  await manager.ensureManagedOpencode(root)
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, true)
  disconnect()
  assert.equal((await manager.probeManagedOpencode(root, { recover: false })).ok, false)
  assert.equal(manager.getManagedOpencodeState().modelVerified, false)
  assert.equal(state.spawns, 0)
  assert.equal((await gate.checkBatchRunnerGate(root)).allowed, true)
  assert.equal(state.spawns, 1)
  assert.equal(state.checks, 2)
})

test('正在启动的宿主不重复拉起，用户关闭后不再轮询或复活', async (t) => {
  const { root, manager, gate, state } = await fixture(t)
  const wait = hold()
  state.onHealth = wait.run
  const pending = manager.restartManagedOpencode(root, { startupTimeoutMs: 5000 })
  await wait.ready
  const check = await gate.checkBatchRunnerGate(root)
  assert.equal(check.allowed, false)
  assert.equal(check.opencode.status, 'starting')
  assert.equal(manager.canAutoOpenManagedOpencode(root), false)
  await manager.stopManagedOpencode({ root })
  wait.release()
  assert.equal((await pending).ok, false)
  assert.equal(manager.getManagedOpencodeUrl(), null)
  assert.equal(manager.readOpencodeLinkState(root).enabled, false)
  assert.equal(state.checks, 0)
  assert.equal(state.spawns, 1)
  assert.equal(state.stops, 1)
})
