import http from 'node:http';
import {readFile} from 'node:fs/promises';
const files = new URL('./dist/', import.meta.url);
const types = {html:'text/html',css:'text/css',mjs:'text/javascript',json:'application/json',png:'image/png',svg:'image/svg+xml',webp:'image/webp',woff2:'font/woff2',txt:'text/plain'};
http.createServer(async (req,res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
    if (!/^[\w.-]+$/.test(name)) throw new Error('Invalid path');
    const bytes = await readFile(new URL(name,files));
    res.writeHead(200, {'Content-Type':(types[name.split('.').at(-1)] || 'application/octet-stream')});
    res.end(bytes);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(Number(process.env.PORT || 4173),'127.0.0.1', () => console.log('http://127.0.0.1:' + (process.env.PORT || 4173)));

