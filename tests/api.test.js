const assert = require('assert');
const sharp = require('sharp');
const { processImageToWebP, generateSampleTestImageBuffer, inspectExif } = require('../services/imageProcessor');
const { generateSalt, hashSecret, verifySecret } = require('../services/security');

async function runTests() {
  console.log('1. Testing SHA-256 + Salt security hashing...');
  const salt = generateSalt(16);
  const hash = hashSecret('123456', salt);
  assert.strictEqual(hash.length, 64, 'SHA-256 hex hash must be 64 chars');
  assert.strictEqual(verifySecret('123456', salt, hash), true, 'Valid PIN must pass');
  assert.strictEqual(verifySecret('000000', salt, hash), false, 'Invalid PIN must fail');

  console.log('2. Testing image normalization, EXIF stripping, WebP lossy/lossless & PSNR/SSIM...');
  const sampleBuf = await generateSampleTestImageBuffer();
  // Create a JPEG with fake EXIF metadata to verify EXIF stripping
  const withExifBuf = await sharp(sampleBuf)
    .jpeg({ quality: 92 })
    .withMetadata({
      exif: {
        IFD0: { Make: 'SmartPhoneTest', Model: 'TestCam Pro' },
      },
    })
    .toBuffer();

  const beforeExif = await inspectExif(withExifBuf);
  assert.strictEqual(beforeExif.hasExif, true, 'Input image should contain test EXIF');

  const lossyRes = await processImageToWebP(withExifBuf, {
    mode: 'lossy',
    quality: 85,
    maxDimension: 1280,
    includeComparison: true,
  });

  assert.strictEqual(lossyRes.exifAudit.after.hasExif, false, 'Output WebP must have 0 EXIF');
  assert.strictEqual(lossyRes.exifAudit.after.hasGps, false, 'Output WebP must have 0 GPS');
  assert.strictEqual(lossyRes.exifAudit.after.sanitized, true, 'Output must be marked sanitized');
  assert.ok(lossyRes.metrics.webpBytes < lossyRes.metrics.pngBytes, 'WebP must be smaller than PNG');
  assert.ok(lossyRes.metrics.psnrDb > 30, `PSNR should be > 30 dB, got ${lossyRes.metrics.psnrDb}`);
  assert.ok(lossyRes.metrics.ssim > 0.9, `SSIM should be > 0.90, got ${lossyRes.metrics.ssim}`);

  const losslessRes = await processImageToWebP(sampleBuf, {
    mode: 'lossless',
    maxDimension: 1280,
  });
  assert.strictEqual(losslessRes.metrics.psnrDb, 99.9, 'Lossless WebP should have 99.9 dB');
  assert.strictEqual(losslessRes.metrics.ssim, 1.0, 'Lossless WebP should have SSIM 1.0');

  console.log('All backend core tests PASSED:', {
    lossyWebpKB: Math.round(lossyRes.metrics.webpBytes / 1024),
    pngKB: Math.round(lossyRes.metrics.pngBytes / 1024),
    psnrDb: lossyRes.metrics.psnrDb,
    ssim: lossyRes.metrics.ssim,
    exifStripped: lossyRes.exifAudit.after.sanitized,
  });
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});

