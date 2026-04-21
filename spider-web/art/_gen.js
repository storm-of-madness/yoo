// ComfyUI client — posts a workflow, polls for completion, saves the first image.
// Usage: node _gen.js <positive_prompt> <negative_prompt> <output_png_path> <width> <height> <seed> <ckpt_name>

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HOST = '127.0.0.1';
const PORT = 8000;

function request(method, url, body, isBinary = false) {
  return new Promise((resolve, reject) => {
    const opts = {
      host: HOST, port: PORT, path: url, method,
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {},
    };
    const req = http.request(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (res.statusCode >= 400) return reject(new Error(`HTTP ${res.statusCode}: ${buf.toString('utf8').slice(0, 500)}`));
        if (isBinary) return resolve(buf);
        try { resolve(JSON.parse(buf.toString('utf8'))); }
        catch (e) { resolve(buf.toString('utf8')); }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function main() {
  const [,, pos, neg, outPath, widthStr, heightStr, seedStr, ckpt] = process.argv;
  if (!pos || !outPath) {
    console.error('Usage: node _gen.js <positive> <negative> <outPath> <width> <height> <seed> <ckpt>');
    process.exit(1);
  }
  const width = parseInt(widthStr || '768', 10);
  const height = parseInt(heightStr || '768', 10);
  const seed = parseInt(seedStr || String(Math.floor(Math.random() * 1e9)), 10);
  const ckptName = ckpt || 'DreamShaper_8_pruned.safetensors';

  const clientId = crypto.randomUUID();

  // Standard SD1.5 txt2img graph. Node IDs are strings.
  const workflow = {
    "3": { // KSampler
      class_type: "KSampler",
      inputs: {
        seed, steps: 28, cfg: 7.0, sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 1.0,
        model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["5", 0],
      },
    },
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: ckptName } },
    "5": { class_type: "EmptyLatentImage", inputs: { width, height, batch_size: 1 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: pos, clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: neg || '', clip: ["4", 1] } },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { images: ["8", 0], filename_prefix: "sw_gen" } },
  };

  const body = JSON.stringify({ prompt: workflow, client_id: clientId });
  const queue = await request('POST', '/prompt', body);
  const promptId = queue.prompt_id;
  if (!promptId) throw new Error('No prompt_id from /prompt: ' + JSON.stringify(queue));
  console.error(`[queued] prompt_id=${promptId} seed=${seed} ${width}x${height}`);

  // Poll /history/<id>
  const start = Date.now();
  let hist = null;
  while (true) {
    await new Promise(r => setTimeout(r, 1500));
    const h = await request('GET', `/history/${promptId}`);
    if (h && h[promptId] && h[promptId].outputs) { hist = h[promptId]; break; }
    const elapsed = Math.floor((Date.now() - start) / 1000);
    if (elapsed % 10 === 0) console.error(`[wait] ${elapsed}s…`);
    if (elapsed > 600) throw new Error('timeout after 600s');
  }
  const outputs = hist.outputs;
  let imgInfo = null;
  for (const nid of Object.keys(outputs)) {
    if (outputs[nid].images && outputs[nid].images.length) {
      imgInfo = outputs[nid].images[0]; break;
    }
  }
  if (!imgInfo) throw new Error('no image in outputs: ' + JSON.stringify(outputs));
  const qs = `filename=${encodeURIComponent(imgInfo.filename)}&subfolder=${encodeURIComponent(imgInfo.subfolder || '')}&type=${encodeURIComponent(imgInfo.type || 'output')}`;
  const bin = await request('GET', `/view?${qs}`, null, true);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bin);
  console.error(`[saved] ${outPath} (${bin.length} bytes, seed=${seed})`);
}

main().catch((e) => { console.error('ERR:', e.message); process.exit(2); });
