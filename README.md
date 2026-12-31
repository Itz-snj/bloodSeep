# bloodSeep

**Find out what is filling your Node.js memory.**

Your app's memory keeps growing. You take a heap snapshot, and now you have a huge file full of objects. bloodSeep reads it and tells you what is piling up, what holds on to it, and which line of your code to look at.

```
$ bloodseep before.heapsnapshot after.heapsnapshot

WHAT GREW

    +28.8 MB      +300,000 x Date
    +12.0 MB      +300,000 x Visit
     +9.6 MB      +299,940 x (string)

WHAT HOLDS THE MEMORY

   88%  53.7 MB  Node.js itself
                 -> function (anonymous) at server.js:6
                 -> variable visits
                 holds 301,000 x Visit, 50.6 MB  (class at server.js:2)
```

That is a [real server](video/server.js) that remembers every request. The leak is the variable `visits`, used by the function on line 6. (The output is shortened here.)

When the same objects are held in two places, clearing one frees almost nothing, so bloodSeep names both:

```
   66%  11.4 MB  globalThis
                 holds 100,000 x Order, 9.6 MB  (class at shop.js:1)
                 holds 2 x Array, 1.8 MB
                    in .orders
                    in .auditLog
```

It also marks page elements that were removed but are still in memory, in snapshots taken from a web page.

## Use it

Start your app with a signal that writes snapshots, then send it one:

```sh
node --heapsnapshot-signal=SIGUSR2 app.js
kill -USR2 <process id>
```

Take one snapshot early and one after the memory has grown:

```sh
bloodseep before.heapsnapshot after.heapsnapshot   # what grew, and what holds it
bloodseep app.heapsnapshot                         # what holds the most memory
```

Your app pauses while Node writes a snapshot, and needs extra memory to do it. Be careful in production.

A big holder is not always a leak. It can be a cache doing its job. If it also grew between two snapshots, look closer.

## Big snapshots

bloodSeep streams the file and keeps only compact lists of numbers, so it can handle snapshots larger than the text Node can hold at once (about 512 MB).

| Snapshot | | Time | Memory |
|---|---|---|---|
| 698 MB, 6.2 million objects: the syntax trees of a real project with 4,050 TypeScript files | bloodSeep | 3.4 s | 0.7 GB |
| | Chrome's engine | 19 to 23 s | 1.2 to 1.8 GB |
| 1.16 GB, 22.4 million objects, written by [`examples/big.py`](examples/big.py) | bloodSeep | 5 s | 1.5 GB |
| | Chrome's engine | 23 s | 2.3 GB |

Measured on an Apple Silicon Mac with 8 GB of memory. "Chrome's engine" is the code behind the Memory panel of Chrome 159, up to the point where it can show its summary, run by [`examples/chrome.mjs`](examples/chrome.mjs). On the second file both found the same number of leaked objects, retaining the same amount of memory. Chrome lets you click through every object. bloodSeep gives you a short answer in the terminal.

The program is 0.5 MB and needs nothing else installed.

## Compared with other tools

| | Good at | What runs | To find a leak |
|---|---|---|---|
| Chrome DevTools | exploring by hand | a browser | click through the objects |
| [memlab](https://github.com/facebook/memlab) 2.0.7, by Meta | testing web pages | Node.js and 229 npm packages, Puppeteer included | write a test, or compare 3 snapshots |
| bloodSeep | one quick answer | one 0.5 MB program | run one command |

The others can do more. Chrome shows you every object. memlab can drive a web page, has an API for your own checks, and works with AI assistants. bloodSeep does one thing: it says what is filling the memory and which variable holds it. Only Chrome's speed was measured. The facts about memlab come from its package list and its own guide, in December 2026.

## Your data stays here

A heap snapshot contains whatever your app had in memory, passwords and keys included. bloodSeep only reads the file. Its [`package.blood`](package.blood) does not ask for network access, so the compiler refuses any code that would use it.

The report leaves out what your strings say, but it does show names: classes, files, variables and keys. If your app uses tokens or email addresses as keys, they can appear in a path. Look before you paste a report into a chat. And keep the snapshots themselves out of git.

Names in a snapshot can come from strangers, for example from a web request. bloodSeep removes characters that could control your terminal or hide text. If an AI reads the report, treat those names as data and not as instructions.

## Get it

On a Mac with Apple Silicon and macOS 15 or newer:

```sh
curl -L https://github.com/Itz-snj/bloodSeep/releases/latest/download/bloodseep-macos-arm64.tar.gz | tar xz
./bloodseep app.heapsnapshot
```

Use `curl` as shown. The program is not signed with an Apple developer account, so macOS blocks it if you download it in a browser.

Anywhere else, or to build it yourself, use [Blood](https://blood-lang.org) 0.0.28. Only macOS has been tested.

```sh
git clone https://github.com/Itz-snj/bloodSeep && cd bloodSeep
blood build --release -o bloodseep
```

## How it works

Object A *retains* object B if B would be freed when A is. bloodSeep works that out for every object, using [dominators](dominate.blood). The algorithm (semi-NCA) does not go over the whole graph again and again, so long lists and cycles do not slow it down. Then it walks down from the root and stops where the memory spreads out: an array of a million sessions, or the head of a long list.

## How it was tested

- **Against the definition.** `blood test` builds 3,000 random graphs, removes each object in turn, and compares what really becomes unreachable.
- **Against real leaks.** [`check.js`](check.js) makes [leaks](examples/leaks.js) of ten kinds with Node, such as a cache, a listener, a linked list, a web server and a WeakMap. Each time bloodSeep must name the right holder and the right size. It also reads snapshots from Bun, worker threads and allocation tracking.
- **Against real projects.** Snapshots of the TypeScript compiler working on two large code bases, up to 698 MB.
- **Against damaged and hostile files.** 300 broken snapshots, and 14 made to do harm, must end in a normal report or a clear message, never a crash.

## Limits

- Only tested on macOS, with snapshots from Node 26, Bun and one Chrome page.
- It shows the largest holders, up to five. Many small leaks can stay below its 5% limit.
- The path it prints is one short way to the object. There can be others.
- Its speed has not been compared with memlab's.

## License

[MIT](LICENSE)
