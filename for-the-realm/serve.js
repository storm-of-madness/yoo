// Tiny static server for local dev. Loads via http:// so module-style assets
// (and CDN scripts that misbehave on file://) work consistently.
// Usage:  node serve.js   then open http://127.0.0.1:8782
// No dependencies. Serves the project root.

const http = require('http');
const fs   = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8782;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.ico':  'image/x-icon',
  '.txt':  'text/plain; charset=utf-8',
  '.md':   'text/plain; charset=utf-8',
};

function safeResolve(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]).replace(/\\/g, '/');
  const rel = clean === '/' ? '/index.html' : clean;
  const full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT)) return null;
  return full;
}

http.createServer((req, res) => {
  const full = safeResolve(req.url);
  if (!full) { res.writeHead(403); return res.end('forbidden'); }
  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); return res.end('404 ' + req.url); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(full).pipe(res);
  });
}).listen(PORT, () => {
  console.log('For the Realm dev server -> http://127.0.0.1:' + PORT);
  console.log('  open that URL in two browser tabs to test P2P locally.');
  console.log('  Ctrl+C to stop.');
});
