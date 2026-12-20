const sharp = require('sharp');
const { admin, entriesRef, mediaRef } = require('../config/firebase');
const { processImageToWebP } = require('./imageProcessor');

async function makeScenePng(title, bg1, bg2, accent) {
  const svg = `
  <svg width="960" height="640" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="960" height="640" fill="url(#g)"/>
    <circle cx="720" cy="180" r="130" fill="${accent}" opacity="0.35"/>
    <circle cx="240" cy="480" r="180" fill="#FFFFFF" opacity="0.25"/>
    <rect x="130" y="150" width="700" height="340" rx="28" fill="#FFFFFF" opacity="0.72"/>
    <rect x="180" y="210" width="220" height="220" rx="20" fill="${accent}" opacity="0.85"/>
    <rect x="440" y="230" width="320" height="24" rx="12" fill="#2A2622" opacity="0.75"/>
    <rect x="440" y="275" width="260" height="18" rx="9" fill="#5E564E" opacity="0.5"/>
    <rect x="440" y="315" width="290" height="18" rx="9" fill="#5E564E" opacity="0.5"/>
    <text x="440" y="395" font-family="sans-serif" font-size="28" font-weight="bold" fill="#2A2622">${title}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 1 }).toBuffer();
}

async function seedIfEmpty(force = false) {
  const snap = await entriesRef.limit(20).get();
  if (!force && !snap.empty) return { seeded: false };
  const existingTitles = new Set(snap.docs.map((d) => d.data()?.title));

  const samples = [
    {
      title: 'Beli kopi & ngobrol sore ☕',
      color: 'pink',
      tag: '16:30 WIB',
      pinned: true,
      isLocked: false,
      blocks: [
        { id: 'b1', type: 'heading', text: 'Sore Tenang di Kafe Melati' },
        {
          id: 'b2',
          type: 'text',
          text: 'Duduk di sudut kafe dekat jendela sambil mencatat ide tugas besar SmartDiary dan menikmati kopi susu hangat.',
        },
      ],
      scene: ['Kopi & Buku Catatan', '#F6D6AD', '#E8B89A', '#6F4E37'],
      caption: 'Kopi & Buku Catatan',
    },
    {
      title: 'Foto langit senja kemarin 🌅',
      color: 'lavender',
      tag: '420 KB (hemat)',
      pinned: true,
      isLocked: false,
      blocks: [
        { id: 'b1', type: 'heading', text: 'Langit Senja di Pantai' },
        {
          id: 'b2',
          type: 'text',
          text: 'Warna gradasi jingga ke ungu saat matahari mulai turun. Foto otomatis terkompres ke WebP tanpa membawa koordinat GPS rumah.',
        },
      ],
      scene: ['Langit Senja di Pantai', '#F7B787', '#9F86C0', '#E07A5F'],
      caption: 'Langit Senja di Pantai',
    },
    {
      title: 'Catatan resep rahasia ibu 🔐',
      color: 'peach',
      tag: 'Terkunci PIN 🔒',
      pinned: true,
      isLocked: true,
      blocks: [
        { id: 'b1', type: 'heading', text: 'Resep Soto Ayam Spesial Keluarga' },
        {
          id: 'b2',
          type: 'text',
          text: 'Bumbu halus: bawang merah, bawang putih, kunyit bakar, jahe, dan kemiri sangrai. Disimpan aman dengan kunci PIN.',
        },
      ],
      scene: null,
      caption: '',
    },
    {
      title: 'Siram tanaman balkon 🌿',
      color: 'mint',
      tag: 'Pagi hari',
      pinned: true,
      isLocked: false,
      blocks: [
        { id: 'b1', type: 'heading', text: 'Koleksi Tanaman Hias' },
        {
          id: 'b2',
          type: 'text',
          text: 'Monstera dan calathea sudah disiram pagi ini. Daun terlihat lebih segar setelah dipindah ke sudut yang cukup cahaya.',
        },
      ],
      scene: ['Koleksi Tanaman Hias', '#D8F3DC', '#95D5B2', '#40916C'],
      caption: 'Koleksi Tanaman Hias',
    },
    {
      title: 'Rencana Akhir Pekan 🟠',
      color: 'white',
      tag: 'Analog 35mm',
      pinned: false,
      isLocked: false,
      blocks: [
        {
          id: 'b1',
          type: 'text',
          text: 'Jalan santai ke taman kota, hunting foto analog tanpa khawatir memori penuh karena semua foto langsung dikonversi ke WebP ringan.',
        },
      ],
      scene: null,
      caption: '',
    },
    {
      title: 'Belanja Mingguan 🛒',
      color: 'white',
      tag: 'Checklist',
      pinned: false,
      isLocked: false,
      blocks: [
        {
          id: 'b1',
          type: 'text',
          text: 'Oatmilk 2L, alpukat mentega, biji chia, bubuk matcha organik, roti gandum...',
        },
        {
          id: 'b2',
          type: 'checklist',
          items: [
            { id: 'c1', text: 'Oatmilk 2L', checked: true },
            { id: 'c2', text: 'Alpukat mentega', checked: true },
            { id: 'c3', text: 'Biji chia organik', checked: true },
            { id: 'c4', text: 'Bubuk matcha', checked: true },
            { id: 'c5', text: 'Roti gandum utuh', checked: false },
            { id: 'c6', text: 'Madu hutan', checked: false },
            { id: 'c7', text: 'Biji kopi arabika', checked: false },
          ],
        },
      ],
      scene: null,
      caption: '',
    },
  ];

  let addedCount = 0;
  for (const item of samples) {
    if (existingTitles.has(item.title)) continue;
    addedCount++;
    const entryRef = entriesRef.doc();
    const mediaIds = [];
    let totalOriginalBytes = 0;
    let totalWebpBytes = 0;

    if (item.scene) {
      const pngBuf = await makeScenePng(...item.scene);
      const processed = await processImageToWebP(pngBuf, { mode: 'lossy', quality: 88, maxDimension: 1280 });
      const mRef = mediaRef.doc();
      await mRef.set({
        entryId: entryRef.id,
        entryTitle: item.title,
        isLocked: item.isLocked,
        caption: item.caption,
        webpBase64: processed.webpBase64,
        metrics: processed.metrics,
        exifAudit: processed.exifAudit,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      mediaIds.push(mRef.id);
      totalOriginalBytes = processed.metrics.pngBytes;
      totalWebpBytes = processed.metrics.webpBytes;
      item.blocks.push({
        id: 'b_img',
        type: 'image',
        mediaId: mRef.id,
        imageIndex: 0,
        caption: item.caption,
      });
    }

    await entryRef.set({
      title: item.title,
      blocks: item.blocks,
      color: item.color,
      tag: item.tag,
      pinned: item.pinned,
      isLocked: item.isLocked,
      mediaIds,
      meta: {
        clientTimestamp: new Date().toISOString(),
        timezone: 'Asia/Jakarta',
        imageCount: mediaIds.length,
        totalOriginalBytes,
        totalWebpBytes,
        savedBytes: Math.max(0, totalOriginalBytes - totalWebpBytes),
      },
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  return { seeded: addedCount > 0, count: addedCount };
}

module.exports = { seedIfEmpty };

