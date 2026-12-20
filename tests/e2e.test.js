const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');

const API_KEY = process.env.API_KEY || 'a64f89fe9e60a4398c534e30c4c322b1b71caf1492b7483583c4122d6a0a9bb0';
const BASE_URL = 'http://127.0.0.1:3099';

async function apiFetch(route, opts = {}) {
  const res = await fetch(`${BASE_URL}${route}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
      ...(opts.headers || {}),
    },
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('Server did not start in time');
}

async function main() {
  const srv = spawn('node', ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: '3099' },
    stdio: 'pipe',
  });

  try {
    await waitForServer();

    // 1. Seed / Fetch entries from Firestore
    await apiFetch('/api/seed', { method: 'POST' });
    const entriesRes = await apiFetch('/api/entries');
    assert.strictEqual(entriesRes.status, 200);
    assert.ok(Array.isArray(entriesRes.data) && entriesRes.data.length >= 1, 'Expected Firestore entries');

    // 2. Test live WebP compression + PSNR/SSIM + EXIF stripping
    const compRes = await apiFetch('/api/media/compress', {
      method: 'POST',
      body: JSON.stringify({ useSample: true, mode: 'lossy', quality: 85, maxDimension: 1280 }),
    });
    assert.strictEqual(compRes.status, 200);
    assert.ok(compRes.data.webpBase64.startsWith('data:image/webp;base64,'));
    assert.strictEqual(compRes.data.exifAudit.after.sanitized, true);

    // 3. Create entry with sample compressed image, verify, export ZIP, then delete
    const createRes = await apiFetch('/api/entries', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Uji Integrasi Firebase',
        tag: 'Test',
        color: 'mint',
        blocks: [
          { id: 'b1', type: 'heading', text: 'Subjudul Uji' },
          { id: 'b2', type: 'text', text: 'Catatan uji otomatis.' },
          { id: 'b3', type: 'checklist', items: [{ id: 'c1', text: 'Cek WebP', checked: true }] },
        ],
        images: [{ base64: compRes.data.originalPreviewBase64, caption: 'Foto Uji' }],
      }),
    });
    assert.strictEqual(createRes.status, 201);
    const createdId = createRes.data.id;

    const detailRes = await apiFetch(`/api/entries/${createdId}`);
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.data.media.length, 1);

    const zipRes = await apiFetch('/api/media/export-zip?format=base64', {
      method: 'POST',
      body: JSON.stringify({ entryId: createdId }),
    });
    assert.strictEqual(zipRes.status, 200);
    assert.ok(zipRes.data.sizeBytes > 100);

    const delRes = await apiFetch(`/api/entries/${createdId}`, { method: 'DELETE' });
    assert.strictEqual(delRes.status, 200);

    // 4. Gallery, settings, security status
    const [galRes, setRes, secRes] = await Promise.all([
      apiFetch('/api/media'),
      apiFetch('/api/settings'),
      apiFetch('/api/security/status'),
    ]);
    assert.strictEqual(galRes.status, 200);
    assert.strictEqual(setRes.status, 200);
    assert.strictEqual(secRes.status, 200);

    console.log('E2E Firebase + Backend Integration PASSED:', {
      seededEntries: entriesRes.data.length,
      galleryPhotos: galRes.data.items.length,
      sampleWebpKB: Math.round(compRes.data.metrics.webpBytes / 1024),
      zipExportBytes: zipRes.data.sizeBytes,
    });
  } finally {
    srv.kill();
  }
}

main().catch((err) => {
  console.error('E2E test failed:', err);
  process.exit(1);
});

