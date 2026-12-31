// Loaded next to server.js while recording: reports its memory and writes snapshots on request.
process.on('message', m => m.save ? process.send({ saved: require('v8').writeHeapSnapshot(m.save) }) : process.send({ heap: process.memoryUsage().heapUsed }))
process.channel.unref()
