// Makes real memory leaks with Node, and checks that seep names the right culprit for each one.
// Then feeds it damaged files, which must end in a clear message and never in a crash.
//
//   blood build --release -o seep && node check.js
const { execFile, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { promisify } = require('util'), run = promisify(execFile);
const seep = path.join(__dirname, 'seep'), leaks = path.join(__dirname, 'examples', 'leaks.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seep-check-'));
let failed = 0, passed = 0;
const say = (ok, name, why) => { ok ? passed++ : failed++; if (!ok) console.log(`FAIL ${name}\n${why}`); };
const look = async (...args) => {
  try { const r = await run(seep, args, { cwd: __dirname, maxBuffer: 1e8 }); return { code: 0, text: r.stdout }; }
  catch (e) { return { code: e.code, text: (e.stdout || '') + (e.stderr || ''), signal: e.signal }; }
};
const snap = async (how, n) => { const f = path.join(dir, `${how}-${n}.heapsnapshot`); await run('node', [leaks, how, f, String(n)]); return f; };
const line = word => fs.readFileSync(leaks, 'utf8').split('\n').findIndex(l => l.includes(word)) + 1;

// Works out retained sizes from the definition: take the object away, add up what the root cannot reach.
function truth(file, name) {
  const s = JSON.parse(fs.readFileSync(file)), m = s.snapshot.meta, W = m.node_fields.length, N = s.nodes.length / W;
  const at = f => m.node_fields.indexOf(f), kinds = m.edge_types[0], first = new Uint32Array(N + 1);
  for (let v = 0; v < N; v++) first[v + 1] = first[v] + s.nodes[v * W + at('edge_count')];
  const table = v => new RegExp(` / part of key .* pair in WeakMap \\(table @${s.nodes[v * W + at('id')]}\\)$`);
  const reach = without => {
    const seen = new Uint8Array(N), todo = [0]; seen[0] = 1; let bytes = 0;
    while (todo.length) {
      const v = todo.pop(); bytes += s.nodes[v * W + at('self_size')];
      for (let e = first[v]; e < first[v + 1]; e++) {
        const k = kinds[s.edges[e * 3]], w = s.edges[e * 3 + 2] / W;
        if (k === 'weak' || (k === 'shortcut' && v) || w === without || seen[w]) continue;
        if (k === 'internal' && / \/ part of key/.test(s.strings[s.edges[e * 3 + 1]]) && table(v).test(s.strings[s.edges[e * 3 + 1]])) continue;
        seen[w] = 1; todo.push(w);
      }
    }
    return bytes;
  };
  for (let e = 0; e < s.edges.length; e += 3)
    if (kinds[s.edges[e]] !== 'element' && kinds[s.edges[e]] !== 'hidden' && s.strings[s.edges[e + 1]] === name) return reach(-1) - reach(s.edges[e + 2] / W);
}
const human = n => { const t = Math.round(n / 1e5); return n < 1e6 ? `${(n / 1e3).toFixed(0)} kB` : t >= 1000 ? `${Math.round(n / 1e6)} MB` : `${(t / 10).toFixed(1)} MB`; };

(async () => {
  const want = {
    map: ['globalThis.shop.orderCache', 'x Order', 'orderCache'], closure: ['process._events.SIGWINCH -> function onResize()', 'x Order', 'seen'],
    list: ['globalThis.queue\n', 'a linked list', 'queue'], emitter: ['globalThis.bus._events.tick', 'x (function)', 'tick'],
    module: ['-> variable held', 'x Order', 'held'], weakmap: ['globalThis.liveKeys', 'x Key', 'liveKeys'],
  };
  const files = {};
  await Promise.all([...Object.keys(want), 'none'].map(async how => files[how] = await snap(how, 20000)));
  for (const [how, [where, what, name]] of Object.entries(want)) {
    const r = await look(files[how]), top = r.text.split('WHAT HOLDS THE MEMORY')[1] || '';
    say(r.code === 0 && top.split('\n')[2].concat('\n').includes(where), `${how}: names the holder`, r.text);
    say(top.includes(what), `${how}: names what it holds`, r.text);
    say(top.split('\n')[2].includes(` ${human(truth(files[how], name))} `), `${how}: right size (${human(truth(files[how], name))})`, r.text);
  }
  const r = await look(files.map);
  say(r.text.includes(`examples/leaks.js:${line('class Order')})`), 'finds the source line of the class', r.text);
  say((await look(files.emitter)).text.includes(`examples/leaks.js:${line("bus.on('tick'")})`), 'finds the source line of a listener', '');
  const none = await look(files.none);
  say(none.code === 0 && none.text.includes('No single object'), 'a healthy program has no culprit', none.text);
  const grew = await look(await snap('map', 1000), files.map);
  say(/WHAT GREW[^]*\+19,000 x Order/.test(grew.text), 'compares two snapshots', grew.text);
  const same = await look(files.map, files.map);
  say(same.text.includes('  Nothing.'), 'nothing grew between a snapshot and itself', same.text);

  // Damaged files.
  const good = fs.readFileSync(await snap('map', 10)), bad = path.join(dir, 'bad');
  const clear = async (name, data) => { const f = `${bad}-${name}`; fs.writeFileSync(f, data); const x = await look(f); fs.unlinkSync(f); return x; };
  for (const [name, data] of Object.entries({ empty: '', text: 'hello', json: '{}', nothing: '{"snapshot":{}}', half: good.subarray(0, good.length / 2) })) {
    const x = await clear(name, data); say(x.code === 2 && x.text.startsWith('seep: '), `refuses a bad file: ${name}`, JSON.stringify(x));
  }
  const gone = await look(path.join(dir, 'missing')); say(gone.code === 2 && gone.text.includes('cannot open'), 'missing file', gone.text);
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const marks = ['"nodes":[', '"edges":[', '"locations":[', '"strings":['].map(m => good.indexOf(m)), jobs = [];
  for (let i = 0; i < 300; i++) {
    let d = Buffer.from(good); const from = [0, ...marks][i % 5];
    if (i % 7 === 0) d = d.subarray(0, rnd(d.length));
    else for (let k = 0; k <= rnd(4); k++) d[from + rnd(i % 2 ? 1500 : 200000) % (d.length - from)] = '0123456789,[]{}"\\x\n'.charCodeAt(rnd(19));
    jobs.push([`mutant-${i}`, d]);
  }
  let crashed = 0; await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) { const [n, d] = jobs.pop(), x = await clear(n, d); if (x.code !== 0 && x.code !== 2) { crashed++; console.log(n, x.code, x.text.slice(-300)); } } }));
  say(crashed === 0, `300 damaged files, ${crashed} crashes`, '');

  fs.rmSync(dir, { recursive: true });
  console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
