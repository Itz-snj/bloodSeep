// Common ways to leak memory. Usage: node leaks.js KIND OUTPUT.heapsnapshot [COUNT]
const v8 = require('v8'), EventEmitter = require('events');
const [, , how, out, count = '60000'] = process.argv, N = Number(count);
class Order { constructor(i) { this.id = i; this.note = 'order number ' + i; } }
class Key { constructor(i) { this.id = i; } }
const held = [];

const leaks = {
  // A cache that never forgets.
  map() { const orderCache = new Map(); globalThis.shop = { orderCache }; for (let i = 0; i < N; i++) orderCache.set('k' + i, new Order(i)); },
  // A listener that keeps a variable alive.
  closure() { const seen = []; process.on('SIGWINCH', function onResize() { return seen.length; }); for (let i = 0; i < N; i++) seen.push(new Order(i)); },
  // A queue nobody empties.
  list() { let head = null; for (let i = 0; i < N; i++) { const o = new Order(i); o.next = head; head = o; } globalThis.orderQueue = head; },
  // Listeners that are added and never removed.
  emitter() {
    const bus = new EventEmitter(); bus.setMaxListeners(0); globalThis.bus = bus;
    for (let i = 0; i < N; i++) { const o = new Order(i);
      bus.on('tick', () => o.id); }
  },
  // A web server that remembers every request.
  server() { const visits = []; for (let i = 0; i < N; i++) visits.push(new Order(i)); require('http').createServer(() => visits.push(new Order(0))).listen(0, '127.0.0.1').unref(); },
  // A variable at the top of a file.
  module() { for (let i = 0; i < N; i++) held.push(new Order(i)); setInterval(() => held.length, 1e6).unref(); },
  // WeakMap values, alive because their keys are.
  weakmap() { const w = new WeakMap(); globalThis.liveKeys = []; for (let i = 0; i < N; i++) { const k = new Key(i); liveKeys.push(k); w.set(k, new Order(i)); } globalThis.w = w; },
  // The same objects in a list and in an index. Clearing only one of them frees nothing.
  index() { const store = { list: [], byId: new Map() }; for (let i = 0; i < N; i++) { const o = new Order(i); store.list.push(o); store.byId.set(i, o); } globalThis.store = store; },
  // The same objects, held by two variables that have nothing to do with each other.
  shared() { globalThis.sessions = []; const audit = []; process.on('SIGWINCH', () => audit.length); for (let i = 0; i < N; i++) { const o = new Order(i); sessions.push(o); audit.push(o); } },
  // Names that do not fit after a dot.
  names() { class Größe { constructor(i) { this.id = i; this.note = 'größe ' + i; } } const a = []; for (let i = 0; i < N; i++) a.push(new Größe(i)); globalThis.app = { 'my list': a }; },
  // One huge string.
  text() { globalThis.hugeText = JSON.stringify(Array.from({ length: N * 10 }, (_, i) => i)); },
  none() {},
};
leaks[how]();
setTimeout(() => v8.writeHeapSnapshot(out), 50); // Gives the server time to start.
