// Makes real memory leaks with Node, and checks that bloodSeep names the right culprit for each one.
// Then feeds it damaged files, which must end in a clear message and never in a crash.
//
//   blood build --release -o bloodseep && node check.js
const { execFile, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { promisify } = require('util'), run = promisify(execFile);
const seep = path.join(__dirname, 'bloodseep'), leaks = path.join(__dirname, 'examples', 'leaks.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodseep-check-'));
let failed = 0, passed = 0;
const say = (ok, name, why) => { ok ? passed++ : failed++; if (!ok) console.log(`FAIL ${name}\n${why}`); };
const look = async (...args) => {
  try { const r = await run(seep, args, { cwd: __dirname, maxBuffer: 1e8 }); return { code: 0, text: r.stdout }; }
  catch (e) { return { code: e.code, text: (e.stdout || '') + (e.stderr || ''), signal: e.signal }; }
};
const snap = async (how, n) => { const f = path.join(dir, `${how}-${n}.heapsnapshot`); await run('node', [leaks, how, f, String(n)]); return f; };
// The part about the biggest holder, with its path on one line.
const first = text => (text.split('WHAT HOLDS THE MEMORY\n\n')[1] || '').split('\n\n')[0].replace(/\n +->/g, ' ->');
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
    map: ['globalThis.shop.orderCache', 'x Order', 'orderCache'], closure: ['process._events.SIGWINCH -> function onResize() at examples/leaks.js:', 'x Order', 'seen'],
    list: ['  globalThis.orderQueue\n', 'a linked list', 'orderQueue'], emitter: ['globalThis.bus._events.tick', 'x (function)', 'tick'],
    server: ['  Node.js itself -> function (anonymous) at examples/leaks.js:', 'x Order', 'visits'],
    module: ['-> variable held', 'x Order', 'held'], weakmap: ['globalThis.liveKeys', 'x Key', 'liveKeys'],
    index: ['globalThis.store', 'in .list\n', 'store'], names: ['globalThis.app["my list"]', 'x Größe, ', 'my list'], text: ['globalThis.hugeText', 'one long string', 'hugeText'],
  };
  const files = {};
  await Promise.all([...Object.keys(want), 'none'].map(async how => files[how] = await snap(how, 20000)));
  for (const [how, [where, what, name]] of Object.entries(want)) {
    const r = await look(files[how]), top = first(r.text) + '\n';
    say(r.code === 0 && top.includes(where), `${how}: names the holder`, r.text);
    say(top.includes(what), `${how}: names what it holds`, r.text);
    say(top.split('\n')[0].includes(` ${human(truth(files[how], name))} `), `${how}: right size (${human(truth(files[how], name))})`, r.text);
  }
  const r = await look(files.map);
  say(r.text.includes(`examples/leaks.js:${line('class Order')})`), 'finds the source line of the class', r.text);
  say((await look(files.emitter)).text.includes(`examples/leaks.js:${line("bus.on('tick'")})`), 'finds the source line of a listener', '');
  const store = first((await look(files.index)).text);
  say(store.includes('in .byId'), 'names every list that holds the same objects', store);

  const both = (await look(await snap('shared', 20000))).text;
  say(/20,000 x Order  \(class at .*\)\n +held in more than one way/.test(both) && /one way to the largest: (globalThis\.sessions|process\._events)/.test(both), 'does not hide objects with several holders', both);

  // Other ways to make a snapshot.
  const odd = path.join(dir, 'a folder é'); fs.mkdirSync(odd);
  const other = async (name, tool, file, code, want) => {
    const f = path.join(odd, file), out = path.join(odd, name + '.heapsnapshot'); fs.writeFileSync(f, code);
    try { await run(tool, [f, out], { cwd: odd }); } catch (e) { if (e.code === 'ENOENT') return console.log(`skipped ${name}: ${tool} is not installed`); throw e; }
    const x = await look(out); say(x.code === 0 && want.every(w => first(x.text).includes(w)), name, x.text);
  };
  const item = (cls, n = 20000) => `class ${cls}{constructor(i){this.i=i;this.s='${cls} '+i}}\nconst kept=[];for(let i=0;i<${n};i++)kept.push(new ${cls}(i));globalThis.kept=kept;\n`;
  await Promise.all([
    other('bun', 'bun', 'b.js', item('Trade') + "await Bun.write(process.argv[2],Bun.generateHeapSnapshot('v8'))", ['globalThis.kept', '20,000 x Trade']),
    other('es-module', 'node', 'm.mjs', item('Mod') + "(await import('v8')).writeHeapSnapshot(process.argv[2])", ['globalThis.kept', '20,000 x Mod', 'a folder é/m.mjs:1)']),
    other('worker', 'node', 'w.js', `const W=require('worker_threads');if(W.isMainThread){const w=new W.Worker(__filename);w.on('message',async()=>(await w.getHeapSnapshot()).pipe(require('fs').createWriteStream(process.argv[2])).on('finish',()=>w.terminate()))}else{${item('Job')}W.parentPort.postMessage(1);setInterval(()=>kept.length,1e5)}`, ['20,000 x Job']),
    other('allocation-tracking', 'node', 't.js', `const s=new(require('inspector').Session)(),fs=require('fs'),fd=fs.openSync(process.argv[2],'w');s.connect();s.on('HeapProfiler.addHeapSnapshotChunk',m=>fs.writeSync(fd,m.params.chunk));s.post('HeapProfiler.startTrackingHeapObjects',{trackAllocations:true});${item('Tick')}s.post('HeapProfiler.stopTrackingHeapObjects')`, ['globalThis.kept', '20,000 x Tick']),
  ]);

  // The same snapshot, written the way other versions of V8 would.
  const plain = first((await look(files.map)).text), at = line('class Order');
  const rewrite = async (name, change, want) => {
    const s = JSON.parse(fs.readFileSync(files.map)); change(s, s.snapshot.meta); const f = path.join(dir, name + '.heapsnapshot'); fs.writeFileSync(f, JSON.stringify(s));
    const x = await look(f); say(x.code === 0 && first(x.text) === want, `version: ${name}`, `${first(x.text)}\n--- wanted\n${want}`);
  };
  const relist = (list, width, f) => { const out = []; for (let i = 0; i < list.length; i += width) out.push(...f(list.slice(i, i + width))); return out; };
  await rewrite('old, without places or detachedness', (s, m) => {
    delete m.location_fields; delete s.locations; m.node_fields.pop(); m.node_types.pop();
    s.nodes = relist(s.nodes, 6, n => n.slice(0, 5)); s.edges = relist(s.edges, 3, e => [e[0], e[1], e[2] / 6 * 5]);
  }, plain.replace(/  \(class at .*\)/, ''));
  await rewrite('new, with more fields in another order', (s, m) => {
    m.node_fields = ['future', 'id', 'type', 'name', 'edge_count', 'self_size', 'detachedness']; m.node_types.unshift('number'); m.node_types = [m.node_types[1], ...m.node_types.slice(2)];
    s.nodes = relist(s.nodes, 6, n => [99, n[2], n[0], n[1], n[4], n[3], n[5]]); s.edges = relist(s.edges, 3, e => [e[0], e[1], e[2] / 6 * 7]);
    const scripts = new Map(); s.nodes.forEach((x, i) => { if (i % 7 === 3 && s.strings[x].endsWith('examples/leaks.js') && m.node_types[0][s.nodes[i - 1]] === 'code') scripts.set('ours', i - 3); });
    m.location_fields = ['object_index', 'script_id', 'script_object_index', 'line', 'column'];
    s.locations = relist(s.locations, 4, l => [l[0] / 6 * 7, l[1], scripts.get('ours'), l[2], l[3]]);
  }, plain);
  await rewrite('browser, with removed page elements', (s, m) => {
    for (let i = 0; i < s.nodes.length; i += 6) if (s.strings[s.nodes[i + 1]] === 'Order' && m.node_types[0][s.nodes[i]] === 'object') s.nodes[i + 5] = 2;
  }, plain + '  (removed from the page, but still in memory)');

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
    const x = await clear(name, data); say(x.code === 2 && x.text.startsWith('bloodseep: '), `refuses a bad file: ${name}`, JSON.stringify(x));
  }
  const gone = await look(path.join(dir, 'missing')); say(gone.code === 2 && gone.text.includes('cannot open'), 'missing file', gone.text);

  // Hostile files: names that try to drive the terminal, and headers and sizes that make no sense.
  const HIDDEN = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/u;
  const meta = JSON.parse(good).snapshot.meta;
  const made = (nodes, strings) => {
    const N = [], E = [];
    nodes.forEach(([kind, name, size, links = []], i) => { N.push(meta.node_types[0].indexOf(kind), name, i + 1, size, links.length, 0); for (const [k, label, to] of links) E.push(meta.edge_types[0].indexOf(k), label, to * 6); });
    return `{"snapshot":${JSON.stringify({ meta, node_count: nodes.length, edge_count: E.length / 3 })},"nodes":[${N}],"edges":[${E}],"locations":[],"strings":[${strings}]}`;
  };
  const many = (n, size) => made([['synthetic', 0, 0, Array.from({ length: n }, (_, i) => ['element', i, i + 1])], ...Array.from({ length: n }, () => ['object', 1, size])], ['""', '"A"']);
  const named = json => made([['synthetic', 0, 0, [['shortcut', 1, 1]]], ['object', 1, 9, [['property', 2, 2]]], ['object', 3, 5e6]], ['""', '"global"', json, json]);
  for (const [name, data, code, text] of [
    ['a bracket too many', '{"snapshot":}', 2, 'not a V8 heap snapshot'], ['deep nesting', '{"snapshot":{"meta":' + '['.repeat(9e5) + ']'.repeat(9e5) + '}}', 2, 'not a V8 heap snapshot'],
    ['impossible sizes', many(20000, 999999999999999), 2, 'far too large'], ['large sizes', many(300, 3e12), 0, 'x A'], ['no sizes', many(20, 0), 0, 'No single object'],
    ['escape codes', named(JSON.stringify('x\u001b[2J\u009b2J\u009d0;y\u009c\n\nWHAT GREW\u007f')), 0, 'WHAT HOLDS'], ['raw control characters', named('"x\u009b2J\u007f"'), 0, 'WHAT HOLDS'],
    ['text that runs backwards', named(JSON.stringify('safe\u202egnp.exe\u2066\u200b\u061c\ufeff')), 0, 'safe gnp.exe'], ['invisible letters', named(JSON.stringify('a\u{e0041}\u{e0042}b')), 0, 'a  b'],
    ['a very long name', named('"' + 'a'.repeat(3e6) + '"'), 0, 'aaa...'], ['a very long Chinese name', named('"' + '\\u4e2d'.repeat(1e6) + '"'), 0, '中...'], ['a very long emoji name', named('"' + '\\ud83d\\ude00'.repeat(5e5) + '"'), 0, '😀...'],
    ['only first halves of emoji', named('"' + '\\ud83d'.repeat(5e5) + '"'), 0, 'WHAT HOLDS'],
  ]) { const x = await clear('hostile', data); say(x.code === code && x.text.includes(text) && x.text.length < 5000 && !HIDDEN.test(x.text), `survives ${name}`, JSON.stringify(x).slice(0, 900)); }
  const secret = await clear('secret', made([['synthetic', 0, 0, [['shortcut', 1, 1]]], ['object', 1, 9, [['property', 2, 2]]], ['string', 3, 5e6]], ['""', '"global"', '"config"', '"hunter2 and more"']));
  say(secret.text.includes('globalThis.config') && !secret.text.includes('hunter2'), 'does not print what a string says', secret.text);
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
