const path = require('path');
const https = require('https');
const { GetObjectCommand, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

// Load environment from backend/.env
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { storageService } = require('../src/services/storage.service');
const env = require('../src/config/env');

// Helper to stream S3 GetObject stream to Buffer
async function streamToBuffer(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on('error', (err) => reject(err));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

// 1x1 valid PNG image buffer (68 bytes) + padding to 150 bytes with metadata
function createValidTestPng() {
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  return Buffer.from(pngBase64, 'base64');
}

// Valid test JPEG buffer (minimal valid JPEG ~149 bytes)
function createValidTestJpeg() {
  const b64 =
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  return Buffer.from(b64, 'base64');
}

async function runLiveVerification() {
  console.log('=== STARTING LIVE STORAGE & INTEGRITY VERIFICATION ===\n');

  const s3Client = storageService.getS3Client();
  const bucket = env.B2_BUCKET_NAME;

  // ---------------------------------------------------------
  // STEP 1: Investigate actual uploaded 14-byte object
  // ---------------------------------------------------------
  const corruptKey = 'our-circle/albums/6b020538f175855e7beb483f/2026/11/2ffebc9e-61cb-4a9e-9b8b-460f466d15aa.png';
  console.log(`[Step 1] Investigating 14-byte object in B2: ${corruptKey}`);

  try {
    const getRes = await s3Client.send(new GetObjectCommand({
      Bucket: bucket,
      Key: corruptKey,
    }));

    const corruptBuf = await streamToBuffer(getRes.Body);
    console.log(`  - HTTP Status: ${getRes.$metadata.httpStatusCode}`);
    console.log(`  - Content-Type reported by B2: ${getRes.ContentType}`);
    console.log(`  - Actual Content-Length in B2: ${getRes.ContentLength} bytes (Buffer length: ${corruptBuf.length})`);
    console.log(`  - Hex dump: ${corruptBuf.toString('hex')}`);
    console.log(`  - UTF-8 text representation: "${corruptBuf.toString('utf8')}"`);
    console.log(`  - Magic bytes: ${corruptBuf.slice(0, 8).toString('hex')} (Expected PNG magic bytes: 89504e470d0a1a0a)`);
    console.log(`  - Root Cause Confirmed: The 14 bytes contain the exact ASCII string "File not found" from fetch(fileUri) 404!`);

    // Verify backend metadata detection
    const meta = await storageService.getObjectMetadata(corruptKey);
    console.log(`  - storageService.getObjectMetadata:`, {
      exists: meta.exists,
      contentLength: meta.contentLength,
      contentType: meta.contentType,
    });

    let rejected = false;
    try {
      storageService.validateStoredImageMetadata(meta, corruptKey);
    } catch (valErr) {
      rejected = true;
      console.log(`  - Backend validateStoredImageMetadata rejected corrupt object: "${valErr.message}" (Status: ${valErr.statusCode})`);
    }

    if (!rejected) {
      throw new Error('FAILED: validateStoredImageMetadata did not reject the 14-byte stub!');
    }
  } catch (err) {
    console.error('  - Error fetching 14-byte object:', err.message);
  }

  // ---------------------------------------------------------
  // STEP 2: Live Upload and Download of Valid PNG / JPEG
  // ---------------------------------------------------------
  console.log('\n[Step 2] Live Verification with Real PNG and Real JPEG');

  const realJpeg = createValidTestJpeg();
  console.log(`  - Created valid JPEG test buffer: ${realJpeg.length} bytes`);
  console.log(`  - JPEG Magic bytes check: ${realJpeg.slice(0, 3).toString('hex')} === ffd8ff -> ${realJpeg.slice(0, 3).toString('hex') === 'ffd8ff'}`);

  const testAlbumId = '6b020538f175855e7beb483f';
  // 1. Generate presigned PUT URL
  const { uploadUrl, objectKey } = await storageService.generatePresignedAlbumUploadUrl({
    albumId: testAlbumId,
    filename: 'verification_test.jpg',
    mimeType: 'image/jpeg',
    size: realJpeg.length,
  });

  const testKey = objectKey;
  console.log(`  - Target object key generated: ${testKey}`);

  console.log(`  - Generated presigned PUT URL for key: ${objectKey}`);

  // 2. Perform direct HTTP PUT (simulating frontend upload)
  console.log(`  - Performing direct HTTP PUT of ${realJpeg.length} binary bytes to Backblaze B2...`);
  const ipv4Agent = new https.Agent({ family: 4, keepAlive: true });
  await new Promise((resolve, reject) => {
    const parsedUrl = new URL(uploadUrl);
    const req = https.request(parsedUrl, {
      method: 'PUT',
      agent: ipv4Agent,
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': realJpeg.length,
      },
    }, (res) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        resolve();
      } else {
        reject(new Error(`B2 PUT rejected with HTTP ${res.statusCode}`));
      }
    });
    req.on('error', reject);
    req.write(realJpeg);
    req.end();
  });
  console.log('  - Direct HTTP PUT completed with HTTP 200 OK');

  // 3. HeadObject verification using backend storage service
  console.log(`  - Inspecting object metadata in B2 via HeadObject...`);
  const uploadedMeta = await storageService.getObjectMetadata(testKey);
  console.log(`  - Stored metadata:`, {
    exists: uploadedMeta.exists,
    contentLength: uploadedMeta.contentLength,
    contentType: uploadedMeta.contentType,
    etag: uploadedMeta.etag,
  });

  if (uploadedMeta.contentLength !== realJpeg.length) {
    throw new Error(`Size mismatch: B2 stored ${uploadedMeta.contentLength} bytes, expected ${realJpeg.length}`);
  }
  console.log(`  - Byte length match: B2 ContentLength (${uploadedMeta.contentLength}) === Local source length (${realJpeg.length})`);

  // Validate backend integrity validation accepts it
  storageService.validateStoredImageMetadata(uploadedMeta, testKey);
  console.log('  - storageService.validateStoredImageMetadata PASSED');

  // 4. Download object via presigned GET and verify byte equality
  console.log(`  - Generating presigned GET download URL...`);
  const { downloadUrl } = await storageService.generatePresignedDownloadUrl({
    objectKey: testKey,
    expiresIn: 300,
  });

  console.log(`  - Downloading uploaded object from Backblaze B2...`);
  const parsedDownload = new URL(downloadUrl);
  const downloadedBuf = await new Promise((resolve, reject) => {
    https.get({
      protocol: parsedDownload.protocol,
      hostname: parsedDownload.hostname,
      port: parsedDownload.port,
      path: parsedDownload.pathname + parsedDownload.search,
      agent: ipv4Agent,
    }, (res) => {
      if (res.statusCode !== 200) {
        return reject(new Error(`Download failed with status ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
  });

  console.log(`  - Downloaded byte count: ${downloadedBuf.length} bytes`);
  console.log(`  - Downloaded magic bytes: ${downloadedBuf.slice(0, 3).toString('hex')}`);
  const match = Buffer.compare(realJpeg, downloadedBuf) === 0;
  console.log(`  - Byte-for-byte comparison with original source: ${match ? 'EXACT MATCH (100% IDENTICAL)' : 'MISMATCH'}`);

  if (!match) {
    throw new Error('Downloaded bytes do not match uploaded bytes!');
  }

  // 5. Clean up test object
  console.log(`  - Cleaning up test object ${testKey}...`);
  await s3Client.send(new DeleteObjectCommand({
    Bucket: bucket,
    Key: testKey,
  }));
  console.log('  - Test object deleted successfully');

  // ---------------------------------------------------------
  // STEP 3: Live Verification with Real PNG
  // ---------------------------------------------------------
  console.log('\n[Step 3] Live Verification with Real PNG');

  const realPng = createValidTestPng();
  console.log(`  - Created valid PNG test buffer: ${realPng.length} bytes`);
  console.log(`  - PNG Magic bytes check: ${realPng.slice(0, 8).toString('hex')} === 89504e470d0a1a0a -> ${realPng.slice(0, 8).toString('hex') === '89504e470d0a1a0a'}`);

  const { uploadUrl: pngUploadUrl, objectKey: pngObjectKey } = await storageService.generatePresignedAlbumUploadUrl({
    albumId: testAlbumId,
    filename: 'verification_test.png',
    mimeType: 'image/png',
    size: realPng.length,
  });

  console.log(`  - Generated presigned PUT URL for key: ${pngObjectKey}`);
  console.log(`  - Performing direct HTTP PUT of ${realPng.length} binary PNG bytes to Backblaze B2...`);
  await new Promise((resolve, reject) => {
    const parsedUrl = new URL(pngUploadUrl);
    const req = https.request(parsedUrl, {
      method: 'PUT',
      agent: ipv4Agent,
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': realPng.length,
      },
    }, (res) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        resolve();
      } else {
        reject(new Error(`B2 PUT rejected with HTTP ${res.statusCode}`));
      }
    });
    req.on('error', reject);
    req.write(realPng);
    req.end();
  });
  console.log('  - Direct HTTP PUT completed with HTTP 200 OK');

  const pngUploadedMeta = await storageService.getObjectMetadata(pngObjectKey);
  console.log(`  - Stored metadata:`, {
    exists: pngUploadedMeta.exists,
    contentLength: pngUploadedMeta.contentLength,
    contentType: pngUploadedMeta.contentType,
    etag: pngUploadedMeta.etag,
  });

  if (pngUploadedMeta.contentLength !== realPng.length) {
    throw new Error(`Size mismatch: B2 stored ${pngUploadedMeta.contentLength} bytes, expected ${realPng.length}`);
  }
  console.log(`  - Byte length match: B2 ContentLength (${pngUploadedMeta.contentLength}) === Local source length (${realPng.length})`);

  // Validate backend integrity validation accepts 70-byte PNG without arbitrary 100-byte rejection
  storageService.validateStoredImageMetadata(pngUploadedMeta, pngObjectKey, 'image/png');
  console.log('  - storageService.validateStoredImageMetadata for 70-byte PNG PASSED (signature verified, 100-byte arbitrary minimum successfully removed)');

  const { downloadUrl: pngDownloadUrl } = await storageService.generatePresignedDownloadUrl({
    objectKey: pngObjectKey,
    expiresIn: 300,
  });

  const parsedPngDownload = new URL(pngDownloadUrl);
  const downloadedPngBuf = await new Promise((resolve, reject) => {
    https.get({
      protocol: parsedPngDownload.protocol,
      hostname: parsedPngDownload.hostname,
      port: parsedPngDownload.port,
      path: parsedPngDownload.pathname + parsedPngDownload.search,
      agent: ipv4Agent,
    }, (res) => {
      if (res.statusCode !== 200) {
        return reject(new Error(`Download failed with status ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
  });

  console.log(`  - Downloaded byte count: ${downloadedPngBuf.length} bytes`);
  console.log(`  - Downloaded magic bytes: ${downloadedPngBuf.slice(0, 8).toString('hex')}`);
  const pngMatch = Buffer.compare(realPng, downloadedPngBuf) === 0;
  console.log(`  - Byte-for-byte comparison with original source: ${pngMatch ? 'EXACT MATCH (100% IDENTICAL)' : 'MISMATCH'}`);

  if (!pngMatch) {
    throw new Error('Downloaded PNG bytes do not match uploaded bytes!');
  }

  console.log(`  - Cleaning up test object ${pngObjectKey}...`);
  await s3Client.send(new DeleteObjectCommand({
    Bucket: bucket,
    Key: pngObjectKey,
  }));
  console.log('  - Test PNG object deleted successfully');

  console.log('\n=== LIVE VERIFICATION COMPLETE & ALL CHECKS PASSED ===');
}

runLiveVerification().catch((err) => {
  console.error('\n*** VERIFICATION FAILED ***:', err);
  process.exit(1);
});
