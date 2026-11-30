const fs = require('node:fs/promises');
const { gzip } = require('node:zlib');
const { promisify } = require('node:util');
const compress = promisify(gzip);

async function trace(session, action, destination) {
  const completed = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve));
  await session.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing,cc,viz,gpu,toplevel',
    transferMode: 'ReturnAsStream',
  });
  try { return await action(); }
  finally {
    await session.send('Tracing.end');
    const { stream } = await completed;
    const chunks = [];
    try {
      let eof;
      do {
        const part = await session.send('IO.read', { handle: stream, size: 1_000_000 });
        chunks.push(Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8'));
        eof = part.eof;
      } while (!eof);
    } finally { await session.send('IO.close', { handle: stream }); }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const redacted = JSON.stringify(data, (_key, value) => {
      if (typeof value !== 'string') return value;
      return value.replace(/(?:https?|file):\/\/[^\s"<>]+/gi, (url) => {
        if (url.startsWith('file:')) return url.includes('/dist/index.html') ? 'file:///dist/index.html' : 'file:///redacted';
        return /^https?:\/\/127\.0\.0\.1:\d+\//.test(url) ? url : 'https://redacted.invalid/';
      });
    });
    await fs.writeFile(destination, await compress(redacted));
  }
}

module.exports = { trace };
