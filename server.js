import express from 'express';
import path from 'path';
import fs from 'fs';
import vm from 'vm';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const BLOCKED_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/metadata.json',
  '/README.md',
]);

// Pré-carregamento único no servidor: gera a tabela binária completa do percurso de 10 km (terY + terRgb)
// uma única vez no boot e serve com cache HTTP imutável para todos os clientes.
const SIDE_OFFSETS = [-220, -155, -108, -68, -40, -23, -13.5, -8.8, -7.8, -5.6, -5.15, 5.15, 5.6, 7.8, 8.8, 13.5, 23, 40, 68, 108, 155, 220];

function srgbToLinear(c) {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

function buildPrebakedWorldLut() {
  const code = fs.readFileSync(path.join(__dirname, 'world-biomes.js'), 'utf8');
  const sandbox = {
    window: {},
    THREE: {
      Vector3: class { set() {} },
      Color: class {
        constructor() { this.r = 0; this.g = 0; this.b = 0; }
        setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
        convertSRGBToLinear() {
          this.r = srgbToLinear(this.r);
          this.g = srgbToLinear(this.g);
          this.b = srgbToLinear(this.b);
          return this;
        }
        lerp(other, t) {
          this.r += (other.r - this.r) * t;
          this.g += (other.g - this.g) * t;
          this.b += (other.b - this.b) * t;
          return this;
        }
      }
    },
    console,
    Math
  };
  vm.runInNewContext(code, sandbox, { filename: 'world-biomes.js' });
  const B = sandbox.window.PPWorldBiomes;
  const lut = B.bakeWorldLUT(SIDE_OFFSETS);

  // Formato binário: [magic 'PPL1'(4B), version(4B), step(4B), stations(4B), cols(4B)] + sideOffsets + terY + terRgb
  const headerBytes = 20;
  const sideBytes = lut.cols * 4;
  const terYBytes = lut.terY.byteLength;
  const terRgbBytes = lut.terRgb.byteLength;
  const buf = Buffer.allocUnsafe(headerBytes + sideBytes + terYBytes + terRgbBytes);
  buf.write('PPL1', 0, 4, 'ascii');
  buf.writeUInt32LE(1, 4);
  buf.writeUInt32LE(lut.step, 8);
  buf.writeUInt32LE(lut.stations, 12);
  buf.writeUInt32LE(lut.cols, 16);

  let off = headerBytes;
  const sideF32 = new Float32Array(lut.sideOffsets);
  Buffer.from(sideF32.buffer, sideF32.byteOffset, sideF32.byteLength).copy(buf, off);
  off += sideBytes;
  Buffer.from(lut.terY.buffer, lut.terY.byteOffset, lut.terY.byteLength).copy(buf, off);
  off += terYBytes;
  Buffer.from(lut.terRgb.buffer, lut.terRgb.byteOffset, lut.terRgb.byteLength).copy(buf, off);

  const etag = `"${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}"`;
  return {
    buf,
    etag,
    meta: {
      version: 1,
      step: lut.step,
      stations: lut.stations,
      cols: lut.cols,
      bytes: buf.length,
      etag
    }
  };
}

let prebakedLut = null;
try {
  prebakedLut = buildPrebakedWorldLut();
  console.log(`World LUT pré-carregada no servidor: ${prebakedLut.meta.stations} estações (${Math.round(prebakedLut.meta.bytes / 1024)} KB)`);
} catch (err) {
  console.error('Falha ao pré-carregar World LUT no servidor:', err);
}

app.use((req, res, next) => {
  if (BLOCKED_FILES.has(req.path)) {
    return res.status(404).end();
  }
  next();
});

app.get('/api/world-lut-meta.json', (req, res) => {
  if (!prebakedLut) return res.status(503).json({ error: 'World LUT indisponível' });
  res.setHeader('Cache-Control', 'no-cache');
  res.json(prebakedLut.meta);
});

app.get('/api/world-lut.bin', (req, res) => {
  if (!prebakedLut) return res.status(503).end();
  res.setHeader('ETag', prebakedLut.etag);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Content-Type', 'application/octet-stream');
  if (req.headers['if-none-match'] === prebakedLut.etag) {
    return res.status(304).end();
  }
  res.send(prebakedLut.buf);
});

app.use(
  express.static(__dirname, {
    dotfiles: 'ignore',
    index: 'index.html',
    setHeaders(res, filePath) {
      if (/\.(glb|bin)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }
  })
);

app.use((req, res) => {
  if (req.method === 'GET' && !path.extname(req.path)) {
    return res.sendFile(path.join(__dirname, 'index.html'));
  }
  res.status(404).end();
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`PowerPace server listening on http://0.0.0.0:${PORT}`);
});
