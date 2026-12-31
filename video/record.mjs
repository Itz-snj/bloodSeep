// Runs server.js for real, sends it requests, and records its memory. Usage: node record.mjs FOLDER
import { fork } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
const here = import.meta.dirname, out = path.resolve(process.argv[2]), LOTS = 300000
const server = fork(path.join(here, 'server.js'), { execArgv: ['-r', path.join(here, 'meter.js')] })
const ask = m => new Promise(r => { server.once('message', r); server.send(m) })
const agent = new http.Agent({ keepAlive: true, maxSockets: 32 })
const get = i => new Promise((ok, no) => http.get({ port: 3000, host: '127.0.0.1', agent, path: '/page/' + i }, r => r.resume().on('end', ok)).on('error', no))
let done = 0
const load = async n => { const end = done + n; let next = done; await Promise.all(Array.from({ length: 32 }, async () => { while (next < end) { await get(next++); done++ } })) }
try {
  await new Promise(r => setTimeout(r, 500))
  await load(1000)
  await ask({ save: path.join(out, 'before.heapsnapshot') })
  const points = [], t0 = Date.now()
  let busy = true
  const watch = (async () => { while (busy) { points.push([Date.now() - t0, done, (await ask({})).heap]); await new Promise(r => setTimeout(r, 100)) } })()
  await load(LOTS); busy = false; await watch
  await ask({ save: path.join(out, 'after.heapsnapshot') })
  fs.writeFileSync(path.join(here, 'memory.json'), JSON.stringify(points))
  console.log(points.length, 'points', points[0], points.at(-1))
} finally { server.kill(); agent.destroy() }
