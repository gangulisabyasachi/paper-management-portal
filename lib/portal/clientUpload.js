'use client';

import JSZip from 'jszip';

export const RECOMMENDED_BYTES = 5 * 1024 * 1024; // 5 MB recommended
export const MAX_BYTES = 10 * 1024 * 1024; // 10 MB Cloudinary Free raw limit
const CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks for GridFS fallback

const ALLOWED_EXTENSIONS = ['.doc', '.docx'];

export function isAllowedManuscriptFile(file) {
  if (!file?.name) return false;
  const lower = file.name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function getMimeTypeForName(filename) {
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) {
    return 'application/msword';
  }
  if (lower.endsWith('.zip')) {
    return 'application/zip';
  }
  return 'application/octet-stream';
}

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function recompressEmbeddedImage(blob, ext) {
  const img = await loadImageFromBlob(blob);
  const maxDim = ext === 'png' ? 1400 : 1600;
  let { width, height } = img;

  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  const outputMime = ext === 'png' ? 'image/png' : 'image/jpeg';
  const quality = ext === 'png' ? undefined : 0.78;

  const compressedBlob = await new Promise((resolve) =>
    canvas.toBlob(resolve, outputMime, quality)
  );

  // Keep whichever is smaller so we never inflate an already-tight image
  if (compressedBlob && compressedBlob.size < blob.size) {
    return compressedBlob;
  }
  return blob;
}

/**
 * Automatically compresses a .docx or .doc file if it exceeds 10 MB.
 * - For .docx: downscales/recompresses large embedded images inside word/media/
 *   while preserving exact internal filenames and repacks with DEFLATE level 9.
 * - For .doc: compresses the legacy binary Word file into a .doc.zip archive.
 */
export async function compressManuscriptIfNeeded(file, onStatus) {
  if (file.size <= MAX_BYTES) {
    return {
      file,
      compressed: false,
      originalSize: file.size,
      finalSize: file.size,
    };
  }

  const lower = file.name.toLowerCase();
  onStatus?.('File exceeds 10 MB — compressing manuscript before upload...');

  if (lower.endsWith('.docx')) {
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const mediaEntries = Object.keys(zip.files).filter((path) => {
      if (zip.files[path].dir) return false;
      const p = path.toLowerCase();
      return (
        p.startsWith('word/media/') &&
        (p.endsWith('.jpg') || p.endsWith('.jpeg') || p.endsWith('.png') || p.endsWith('.webp'))
      );
    });

    for (const path of mediaEntries) {
      try {
        const rawBlob = await zip.files[path].async('blob');
        if (rawBlob.size > 150 * 1024) {
          const ext = path.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
          const optimized = await recompressEmbeddedImage(rawBlob, ext);
          if (optimized.size < rawBlob.size) {
            zip.file(path, await optimized.arrayBuffer());
          }
        }
      } catch {
        // Keep original media entry if browser cannot decode a specialty format (e.g. EMF/TIFF)
      }
    }

    const repackedBlob = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
    });

    const compressedFile = new File([repackedBlob], file.name, {
      type: getMimeTypeForName(file.name),
    });

    if (compressedFile.size > MAX_BYTES) {
      throw new Error(
        `Even after auto-compression (${(compressedFile.size / (1024 * 1024)).toFixed(2)} MB), this .docx still exceeds the 10 MB limit. Please reduce high-resolution images inside Word and retry.`
      );
    }

    return {
      file: compressedFile,
      compressed: true,
      originalSize: file.size,
      finalSize: compressedFile.size,
    };
  }

  // Legacy .doc: zip with DEFLATE level 9
  const zip = new JSZip();
  zip.file(file.name, await file.arrayBuffer());
  const zippedBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  const zippedName = `${file.name}.zip`;
  const compressedFile = new File([zippedBlob], zippedName, {
    type: 'application/zip',
  });

  if (compressedFile.size > MAX_BYTES) {
    throw new Error(
      `Compressed .doc (${(compressedFile.size / (1024 * 1024)).toFixed(2)} MB) still exceeds the 10 MB limit. Please save as .docx or reduce embedded image sizes.`
    );
  }

  return {
    file: compressedFile,
    compressed: true,
    originalSize: file.size,
    finalSize: compressedFile.size,
  };
}

/**
 * Compresses if > 10 MB, then uploads directly to Cloudinary (when configured)
 * or via 2 MB chunks to MongoDB GridFS (when Cloudinary env vars are not set).
 */
export async function uploadManuscriptFile(rawFile, onStatus) {
  const { file, compressed, originalSize, finalSize } =
    await compressManuscriptIfNeeded(rawFile, onStatus);

  onStatus?.('Preparing secure upload...');

  const signRes = await fetch('/api/portal/uploads/sign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      size: file.size,
    }),
  });
  const signData = await signRes.json();
  if (!signRes.ok) {
    throw new Error(signData.error || 'Failed to initialize upload.');
  }

  if (signData.mode === 'cloudinary') {
    onStatus?.('Uploading manuscript to Cloudinary...');
    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', signData.apiKey);
    formData.append('timestamp', String(signData.timestamp));
    formData.append('signature', signData.signature);
    formData.append('folder', signData.folder);
    if (signData.publicId) {
      formData.append('public_id', signData.publicId);
    }

    const cloudRes = await fetch(
      `https://api.cloudinary.com/v1_1/${signData.cloudName}/raw/upload`,
      {
        method: 'POST',
        body: formData,
      }
    );
    const cloudData = await cloudRes.json();
    if (!cloudRes.ok) {
      throw new Error(
        cloudData?.error?.message || 'Cloudinary upload failed.'
      );
    }

    return {
      storage: 'cloudinary',
      url: cloudData.secure_url,
      publicId: cloudData.public_id,
      filename: file.name,
      originalName: rawFile.name,
      mimeType: getMimeTypeForName(file.name),
      size: finalSize,
      compressed,
      originalSize,
    };
  }

  // Fallback: 2 MB chunked upload into MongoDB GridFS
  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_BYTES));
  const uploadId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  let result = null;
  for (let i = 0; i < totalChunks; i++) {
    onStatus?.(`Uploading chunk ${i + 1} of ${totalChunks}...`);
    const start = i * CHUNK_BYTES;
    const end = Math.min(file.size, start + CHUNK_BYTES);
    const chunkBlob = file.slice(start, end);

    const fd = new FormData();
    fd.append('uploadId', uploadId);
    fd.append('chunkIndex', String(i));
    fd.append('totalChunks', String(totalChunks));
    fd.append('filename', file.name);
    fd.append('mimeType', getMimeTypeForName(file.name));
    fd.append('chunk', chunkBlob, file.name);

    const chunkRes = await fetch('/api/portal/uploads/chunk', {
      method: 'POST',
      body: fd,
    });
    const chunkData = await chunkRes.json();
    if (!chunkRes.ok) {
      throw new Error(chunkData.error || 'Chunk upload failed.');
    }
    if (chunkData.complete) {
      result = chunkData;
    }
  }

  return {
    storage: 'gridfs',
    gridFsId: result.gridFsId,
    filename: file.name,
    originalName: rawFile.name,
    mimeType: getMimeTypeForName(file.name),
    size: finalSize,
    compressed,
    originalSize,
  };
}

function sha256FallbackHex(bytes) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Computes a SHA-256 hex digest of a File in-browser without uploading it.
 * Falls back to a pure-JS SHA-256 implementation when crypto.subtle is
 * unavailable (e.g. non-HTTPS / LAN IP dev contexts).
 */
export async function computeFileHash(file) {
  const buffer = await file.arrayBuffer();
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackHex(new Uint8Array(buffer));
}

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Extracts plain text from a .docx or .doc File in-memory for AI & plagiarism screening
 * before pushing anything to file storage.
 */
export async function extractManuscriptText(file) {
  const lower = (file?.name || '').toLowerCase();
  const buffer = await file.arrayBuffer();

  if (lower.endsWith('.docx')) {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) {
      throw new Error('Could not read text from this .docx file (missing word/document.xml).');
    }

    const text = decodeXmlEntities(
      docXml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<w:tab\/>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (text.split(/\s+/).filter(Boolean).length < 25) {
      throw new Error(
        'Extracted text is too short (fewer than 25 words). Please upload a valid text-based Word manuscript.'
      );
    }
    return text;
  }

  // Legacy .doc: extract readable ASCII word sequences
  const bytes = new Uint8Array(buffer);
  const rawAscii = Array.from(bytes, (b) =>
    b >= 32 && b <= 126 ? String.fromCharCode(b) : b === 10 || b === 13 ? '\n' : ' '
  ).join('');
  const cleaned = rawAscii
    .replace(/[^A-Za-z0-9.,;:'"()\-?!\n ]+/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.split(/\s+/).length >= 4)
    .join('\n');

  if (cleaned.split(/\s+/).filter(Boolean).length < 25) {
    throw new Error(
      'Could not extract enough readable text from this legacy .doc file. Please save it as .docx and retry.'
    );
  }
  return cleaned;
}
