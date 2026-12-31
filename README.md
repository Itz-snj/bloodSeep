# seep

**Find out what is filling your Node.js memory.**

Your app's memory keeps growing. You take a heap snapshot, and now you have a huge file full of objects. `seep` reads it and tells you what is piling up, what holds on to it, and which line of your code to look at.

```
$ seep before.heapsnapshot after.heapsnapshot

WHAT GREW

     +1.9 MB       +20,000 x Date
     +960 kB       +20,000 x Visit
     ...

WHAT HOLDS THE MEMORY

   44%  5.9 MB  ... -> function (anonymous) at server.js:4 -> variable visits
        20,000 x Visit, 5.8 MB  (class at server.js:2)
```

That is a real server that remembers every request. The leak is the variable `visits`, used in `server.js` on line 4. (The output is shortened here.)

## Use it

Start your app with a signal that writes snapshots, then send it one:

```sh
node --heapsnapshot-signal=SIGUSR2 app.js
kill -USR2 <process id>
```

Take one snapshot early and one after the memory has grown:

```sh
seep before.heapsnapshot after.heapsnapshot   # what grew, and what holds it
seep app.heapsnapshot                         # what holds the most memory
```

Your app pauses while Node writes a snapshot, and needs extra memory to do it. Be careful in production.

A big holder is not always a leak. It can be a cache doing its job. If it also grew between two snapshots, look closer.

## Big snapshots

`seep` streams the file and keeps only compact lists of numbers, so it can handle snapshots larger than the text Node can hold at once (about 512 MB).

| Snapshot | | Time | Memory |
|---|---|---|---|
| 375 MB, written by Node, 5.7 million objects | seep | 1.3 s | 0.4 GB |
| | Chrome's engine | 7 s | 1.7 GB |
| 1.16 GB, written by [`examples/big.py`](examples/big.py), 22.4 million objects | seep | 4.4 s | 1.6 GB |
| | Chrome's engine | 23 s | 2.3 GB |

Measured on an Apple Silicon Mac with 8 GB of memory. "Chrome's engine" is the code behind the Memory panel of Chrome 159, up to the point where it can show its summary, run by [`examples/chrome.mjs`](examples/chrome.mjs). Both found the same number of leaked objects, retaining the same amount of memory. Chrome lets you click through every object. `seep` gives you a short answer in the terminal.

The program is 0.4 MB and needs nothing else installed.

## Your data stays here

A heap snapshot contains whatever your app had in memory, passwords and keys included. `seep` only reads the file. Its [`package.blood`](package.blood) does not ask for network access, so the compiler refuses any code that would use it.

## Get it

There are no ready-made downloads yet. With [Blood](https://blood-lang.org) 0.0.28:

```sh
git clone https://github.com/Itz-snj/seep && cd seep
blood build --release -o seep
```

## How it works

Object A *retains* object B if B would be freed when A is. `seep` works that out for every object, using [dominators](dominate.blood). The algorithm (semi-NCA) does not go over the whole graph again and again, so long lists and cycles do not slow it down. Then it walks down from the root and stops where the memory spreads out: an array of a million sessions, or the head of a long list.

## How it was tested

- **Against the definition.** `blood test` builds 3,000 random graphs, removes each object in turn, and compares what really becomes unreachable.
- **Against real leaks.** [`check.js`](check.js) makes six kinds of [leaks](examples/leaks.js) with Node: a cache, a listener, a linked list, an event emitter, a module variable and a WeakMap. Each time `seep` must name the right holder and the right size.
- **Against damaged files.** 300 broken snapshots must end in a normal report or a clear message, never a crash.

## Limits

- Only tested on macOS with snapshots from Node 26. Chrome writes the same format, but its snapshots are untested.
- It shows the largest holders, up to five. Many small leaks can stay below its 5% limit.
- The path it prints is one short way to the object. There can be others.
- It has not been compared with memlab.

## License

[MIT](LICENSE)
