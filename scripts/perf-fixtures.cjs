const { createHash } = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
const { qaRequire } = require('./qa-env.cjs');

function silence() {
  const rate = 8_000;
  const wav = Buffer.alloc(44 + rate * 2 * 100);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

function cover(seed, size) {
  const { PNG } = qaRequire('pngjs');
  const image = new PNG({ width: size, height: size });
  const phase = seed * 1.71;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      const wave = Math.sin(x * .027 + phase) + Math.cos(y * .019 - phase);
      for (let channel = 0; channel < 3; channel++) {
        image.data[at + channel] = 127 + Math.round(67 * Math.sin(phase + channel * 2.1 + wave) + 51 * Math.cos((x + y) * .012 - phase));
      }
      image.data[at + 3] = 255;
    }
  }
  return PNG.sync.write(image);
}

async function serveFixtures() {
  const audio = silence();
  const images = [96, 320, 800].map((size) => Array.from({ length: 12 }, (_, seed) => cover(seed, size)));
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' };
    if (url.pathname.startsWith('/audio/')) {
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]), audio.length - 1) : audio.length - 1;
      if (end < start) { res.writeHead(416, { 'Content-Range': `bytes */${audio.length}` }).end(); return; }
      const body = audio.subarray(start, end + 1);
      const partial = range ? { 'Content-Range': `bytes ${start}-${end}/${audio.length}` } : {};
      res.writeHead(range ? 206 : 200, { ...headers, ...partial, 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Content-Length': body.length }).end(body);
    } else if (url.pathname.startsWith('/cover/')) {
      const seed = createHash('sha256').update(url.pathname).digest()[0] % 12;
      const size = Number(url.searchParams.get('size')) || 800;
      const body = images[size <= 100 ? 0 : size <= 400 ? 1 : 2][seed];
      res.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Content-Length': body.length }).end(body);
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

function lyricFixture() {
  const phrases = ['星光倒映在无边的深海', '翻过遥远山谷和午夜森林', '今夜你我依然航向彼岸', '数不清的银色浪花在脚边轻响'];
  const lines = Array.from({ length: 28 }, (_, index) => ({
    timeMs: 500 + index * 3500,
    text: phrases[index % phrases.length],
    translation: 'Under the starlight, we sail towards the shore again',
    bg: index % 3 === 0 ? { text: '今夜一起远航' } : undefined,
  }));
  const yrc = lines.map(({ timeMs, text }) => `[${timeMs},${text.length * 210}]` + [...text].map((word, i) => `(${timeMs + i * 210},210,0)${word}`).join('')).join('\n');
  return { source: 'netease', lines, yrc, raw: '' };
}

function recommendedTracks(origin) {
  return Array.from({ length: 72 }, (_, index) => ({
    id: `qq:perf-${index}`, sourceId: `perf-${index}`, platform: 'qq',
    title: `星流样本 ${index + 1}`, artist: `歌手 ${index % 9 + 1}`, duration: 100,
    cover: `${origin}/cover/recommend-${index}?size=320`, originalUrl: '', fallbackUrl: '',
  }));
}

module.exports = { serveFixtures, lyricFixture, recommendedTracks };
