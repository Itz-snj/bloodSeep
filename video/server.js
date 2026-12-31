const http = require('node:http')
class Visit { constructor(url) { this.url = url; this.at = new Date() } }

const visits = []

http.createServer((req, res) => {
  visits.push(new Visit(req.url))
  res.end('hello')
}).listen(3000, '127.0.0.1')
