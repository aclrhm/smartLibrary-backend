const express = require('express');
const { admin, db, entriesRef, mediaRef, settingsRef } = require('../config/firebase');
const { decodeBase64Image, processImageToWebP } = require('../services/imageProcessor');
const { verifySecret } = require('../services/security');

const router = express.Router();

const MAX_TEXT_BLOCKS = 100;
const MAX_IMAGES = 5;
const ALLOWED_COLORS = new Set(['white', 'pink', 'lavender', 'peach', 'mint']);

async function getCompressionDefaults() {
  const doc = await settingsRef.doc('compression').get();
  if (!doc.exists) {
    return { mode: 'lossy', quality: 85, maxDimension: 1280, autoStripExif: true, exportFormat: 'webp' };
  }
  return { mode: 'lossy', quality: 85, maxDimension: 1280, autoStripExif: true, exportFormat: 'webp', ...doc.data() };
}

function sanitizeBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  const cleaned = [];
  for (const b of blocks.slice(0, MAX_TEXT_BLOCKS)) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'heading' || b.type === 'text') {
      const text = typeof b.text === 'string' ? b.text.trim() : '';
      if (text.length > 0) {
        cleaned.push({
          id: String(b.id || `blk_${cleaned.length + 1}`),
          type: b.type,
          text: text.slice(0, 5000),
        });
      }
    } else if (b.type === 'checklist') {
      const items = Array.isArray(b.items)
        ? b.items
            .filter((it) => it && typeof it.text === 'string' && it.text.trim().length > 0)
            .map((it, idx) => ({
              id: String(it.id || `chk_${idx + 1}`),
              text: it.text.trim().slice(0, 500),
              checked: Boolean(it.checked),
            }))
        : [];
      if (items.length > 0) {
        cleaned.push({
          id: String(b.id || `blk_${cleaned.length + 1}`),
          type: 'checklist',
          items,
        });
      }
    } else if (b.type === 'image') {
      cleaned.push({
        id: String(b.id || `blk_${cleaned.length + 1}`),
        type: 'image',
        mediaId: b.mediaId ? String(b.mediaId) : null,
        imageIndex: typeof b.imageIndex === 'number' ? b.imageIndex : 0,
        caption: typeof b.caption === 'string' ? b.caption.trim().slice(0, 300) : '',
      });
    }
  }
  return cleaned;
}

async function checkPinHeaderIfNeeded(req) {
  const secDoc = await settingsRef.doc('security').get();
  if (!secDoc.exists || !secDoc.data()?.hash) return true;
  const { salt, hash } = secDoc.data();
  const pin = req.header('x-journal-pin') || '';
  return verifySecret(pin, salt, hash);
}

// GET /api/entries — list entries (thumbnails & summary; locked content masked unless unlocked)
router.get('/', async (req, res) => {
  try {
    const snap = await entriesRef.orderBy('createdAt', 'desc').limit(100).get();
    const pinOk = await checkPinHeaderIfNeeded(req);

    const items = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data();
        const isLocked = Boolean(data.isLocked);
        let thumbnailBase64 = null;
        let firstMediaMetrics = null;

        if (!isLocked || pinOk) {
          const mediaIds = Array.isArray(data.mediaIds) ? data.mediaIds : [];
          if (mediaIds.length > 0) {
            const mDoc = await mediaRef.doc(mediaIds[0]).get();
            if (mDoc.exists) {
              const mData = mDoc.data();
              thumbnailBase64 = mData.webpBase64 || null;
              firstMediaMetrics = mData.metrics || null;
            }
          }
        }

        const blocks = Array.isArray(data.blocks) ? data.blocks : [];
        const maskedBlocks = isLocked && !pinOk ? [] : blocks;

        return {
          id: d.id,
          title: data.title || 'Tanpa Judul',
          blocks: maskedBlocks,
          color: data.color || 'white',
          tag: data.tag || '',
          pinned: Boolean(data.pinned),
          isLocked,
          mediaIds: Array.isArray(data.mediaIds) ? data.mediaIds : [],
          thumbnailBase64,
          firstMediaMetrics,
          meta: data.meta || {},
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
        };
      })
    );

    res.json(items);
  } catch (err) {
    console.error('GET /api/entries error:', err);
    res.status(500).json({ error: 'Gagal mengambil daftar jurnal' });
  }
});

// GET /api/entries/:id — single entry with full blocks and compressed WebP media
router.get('/:id', async (req, res) => {
  try {
    const doc = await entriesRef.doc(req.params.id).get();
    if (!doc.exists) {
      return res.status(404).json({ error: 'Jurnal tidak ditemukan' });
    }
    const data = doc.data();
    if (data.isLocked) {
      const pinOk = await checkPinHeaderIfNeeded(req);
      if (!pinOk) {
        return res.status(403).json({
          error: 'Jurnal ini terkunci PIN. Masukkan PIN/Password terlebih dahulu.',
          locked: true,
          id: doc.id,
          title: data.title,
        });
      }
    }

    const mediaIds = Array.isArray(data.mediaIds) ? data.mediaIds : [];
    const media = [];
    for (const mId of mediaIds) {
      const mDoc = await mediaRef.doc(mId).get();
      if (mDoc.exists) {
        const mData = mDoc.data();
        media.push({
          id: mDoc.id,
          webpBase64: mData.webpBase64,
          metrics: mData.metrics,
          exifAudit: mData.exifAudit,
          caption: mData.caption || '',
          createdAt: mData.createdAt?.toDate ? mData.createdAt.toDate().toISOString() : null,
        });
      }
    }

    res.json({
      id: doc.id,
      title: data.title || 'Tanpa Judul',
      blocks: data.blocks || [],
      color: data.color || 'white',
      tag: data.tag || '',
      pinned: Boolean(data.pinned),
      isLocked: Boolean(data.isLocked),
      mediaIds,
      media,
      meta: data.meta || {},
      createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : null,
      updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
    });
  } catch (err) {
    console.error('GET /api/entries/:id error:', err);
    res.status(500).json({ error: 'Gagal mengambil detail jurnal' });
  }
});

// POST /api/entries — create block-based entry and compress attached images to WebP automatically
router.post('/', async (req, res) => {
  try {
    const {
      title = '',
      blocks,
      images = [],
      color = 'white',
      tag = '',
      pinned = false,
      isLocked = false,
      compressionOptions = {},
      clientTimestamp,
      timezone,
    } = req.body;

    const cleanBlocks = sanitizeBlocks(blocks);
    if (cleanBlocks.length === 0 && (!Array.isArray(images) || images.length === 0)) {
      return res.status(400).json({ error: 'Isi jurnal tidak boleh kosong' });
    }
    if (!Array.isArray(images) || images.length > MAX_IMAGES) {
      return res.status(400).json({ error: `Maksimal ${MAX_IMAGES} gambar per entri` });
    }

    const defaults = await getCompressionDefaults();
    const opts = {
      mode: compressionOptions.mode || defaults.mode,
      quality: compressionOptions.quality || defaults.quality,
      maxDimension: compressionOptions.maxDimension || defaults.maxDimension,
      includeComparison: true,
    };

    const entryRef = entriesRef.doc();
    const mediaIds = [];
    const savedMediaSummaries = [];
    let totalOriginalBytes = 0;
    let totalWebpBytes = 0;

    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      if (!img || typeof img.base64 !== 'string' || !img.base64.length) {
        return res.status(400).json({ error: 'Format gambar tidak valid' });
      }
      const { buffer } = decodeBase64Image(img.base64);
      const processed = await processImageToWebP(buffer, opts);

      const mRef = mediaRef.doc();
      await mRef.set({
        entryId: entryRef.id,
        entryTitle: String(title || 'Tanpa Judul').slice(0, 200),
        isLocked: Boolean(isLocked),
        caption: typeof img.caption === 'string' ? img.caption.slice(0, 300) : '',
        webpBase64: processed.webpBase64,
        metrics: processed.metrics,
        exifAudit: processed.exifAudit,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      mediaIds.push(mRef.id);
      savedMediaSummaries.push({
        id: mRef.id,
        metrics: processed.metrics,
        exifAudit: processed.exifAudit,
      });
      totalOriginalBytes += processed.metrics.pngBytes || processed.metrics.originalBytes;
      totalWebpBytes += processed.metrics.webpBytes;
    }

    // Link image blocks to created mediaIds
    let nextImgIdx = 0;
    const linkedBlocks = cleanBlocks.map((b) => {
      if (b.type === 'image') {
        const mId = b.mediaId || mediaIds[b.imageIndex] || mediaIds[nextImgIdx] || null;
        nextImgIdx++;
        return { ...b, mediaId: mId };
      }
      return b;
    });

    // If images were uploaded without explicit image blocks, append image blocks automatically
    if (mediaIds.length > 0 && !linkedBlocks.some((b) => b.type === 'image')) {
      mediaIds.forEach((mId, idx) => {
        linkedBlocks.push({
          id: `blk_img_${idx + 1}`,
          type: 'image',
          mediaId: mId,
          imageIndex: idx,
          caption: images[idx]?.caption || '',
        });
      });
    }

    const safeColor = ALLOWED_COLORS.has(color) ? color : 'white';
    const docData = {
      title: String(title || 'Catatan Tanpa Judul').slice(0, 200),
      blocks: linkedBlocks,
      color: safeColor,
      tag: String(tag || '').slice(0, 60),
      pinned: Boolean(pinned),
      isLocked: Boolean(isLocked),
      mediaIds,
      meta: {
        clientTimestamp: clientTimestamp || new Date().toISOString(),
        timezone: timezone || 'Asia/Jakarta',
        imageCount: mediaIds.length,
        totalOriginalBytes,
        totalWebpBytes,
        savedBytes: Math.max(0, totalOriginalBytes - totalWebpBytes),
      },
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    await entryRef.set(docData);

    res.status(201).json({
      id: entryRef.id,
      mediaIds,
      mediaSummaries: savedMediaSummaries,
      meta: docData.meta,
    });
  } catch (err) {
    console.error('POST /api/entries error:', err);
    res.status(500).json({ error: 'Gagal menyimpan jurnal dan mengompres gambar' });
  }
});

// PATCH /api/entries/:id — update checklist, blocks, lock status, color, tag
router.patch('/:id', async (req, res) => {
  try {
    const docRef = entriesRef.doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Jurnal tidak ditemukan' });
    }
    const existing = snap.data();
    if (existing.isLocked) {
      const pinOk = await checkPinHeaderIfNeeded(req);
      if (!pinOk) {
        return res.status(403).json({ error: 'PIN diperlukan untuk mengubah jurnal terkunci' });
      }
    }

    const updates = {
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    if (typeof req.body.title === 'string') {
      updates.title = req.body.title.slice(0, 200);
    }
    if (Array.isArray(req.body.blocks)) {
      updates.blocks = sanitizeBlocks(req.body.blocks);
    }
    if (typeof req.body.color === 'string' && ALLOWED_COLORS.has(req.body.color)) {
      updates.color = req.body.color;
    }
    if (typeof req.body.tag === 'string') {
      updates.tag = req.body.tag.slice(0, 60);
    }
    if (typeof req.body.pinned === 'boolean') {
      updates.pinned = req.body.pinned;
    }
    if (typeof req.body.isLocked === 'boolean') {
      updates.isLocked = req.body.isLocked;
      // Sync lock flag to linked media
      const mediaIds = Array.isArray(existing.mediaIds) ? existing.mediaIds : [];
      const batch = db.batch();
      mediaIds.forEach((mId) => {
        batch.update(mediaRef.doc(mId), { isLocked: req.body.isLocked });
      });
      if (mediaIds.length > 0) await batch.commit();
    }

    await docRef.update(updates);
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    console.error('PATCH /api/entries/:id error:', err);
    res.status(500).json({ error: 'Gagal memperbarui jurnal' });
  }
});

// DELETE /api/entries/:id — delete entry and its associated media docs
router.delete('/:id', async (req, res) => {
  try {
    const docRef = entriesRef.doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Jurnal tidak ditemukan' });
    }
    const existing = snap.data();
    if (existing.isLocked) {
      const pinOk = await checkPinHeaderIfNeeded(req);
      if (!pinOk) {
        return res.status(403).json({ error: 'PIN diperlukan untuk menghapus jurnal terkunci' });
      }
    }

    const mediaIds = Array.isArray(existing.mediaIds) ? existing.mediaIds : [];
    const batch = db.batch();
    mediaIds.forEach((mId) => batch.delete(mediaRef.doc(mId)));
    batch.delete(docRef);
    await batch.commit();

    res.json({ ok: true, deletedMediaCount: mediaIds.length });
  } catch (err) {
    console.error('DELETE /api/entries/:id error:', err);
    res.status(500).json({ error: 'Gagal menghapus jurnal' });
  }
});

module.exports = router;

