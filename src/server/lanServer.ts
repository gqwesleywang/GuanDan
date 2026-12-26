/**
 * 独立局域网联机服务器：承载 dist/ 静态构建产物与 /ws 联机服务。
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { attachLanToHttpServer, getLanIpv4Addresses } from './viteLanPlugin.ts';

const PORT = Number(process.env.PORT ?? 4175);
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.m4a': 'audio/mp4',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  if (handleHttpApi(req, res)) return;
  const rawPath = (req.url ?? '/').split('?')[0]!;
  const rel = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
  const full = path.resolve(DIST_DIR, rel);
  const insideDist = full === DIST_DIR || full.startsWith(DIST_DIR + path.sep);
  if (!insideDist || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    const fallback = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(fallback)) {
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME['.html']!);
      fs.createReadStream(fallback).pipe(res);
      return;
    }
    res.statusCode = 404;
    res.end('Not found');
    return;
  }
  const ext = path.extname(full);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
  fs.createReadStream(full).pipe(res);
});

const { handleHttpApi } = attachLanToHttpServer(server);

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIpv4Addresses();
  console.log(`满级掼蛋联机服已启动：http://localhost:${PORT}`);
  for (const ip of ips) {
    console.log(`  局域网地址：http://${ip}:${PORT}`);
  }
});
