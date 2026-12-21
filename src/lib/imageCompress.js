// ============================================================================
// CLIENT-SIDE CAMERA & DOCUMENT IMAGE COMPRESSOR (Adaptive <= 90 KB JPEG)
// + LIVE VIDEO CAPTURE + IST WATERMARK STAMPER
// ============================================================================
import { formatIstDateTime } from './crypto.js';

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Compression failed'));
        else resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

async function stampAndCompressCanvas(canvas, width, height, watermarkLabel = '', targetMaxKb = 90) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const barH = Math.max(24, Math.round(height * 0.08));
  ctx.fillStyle = 'rgba(9, 27, 46, 0.84)';
  ctx.fillRect(0, height - barH, width, barH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.max(11, Math.round(barH * 0.42))}px sans-serif`;
  const capturedAt = new Date().toISOString();
  const refLabel = String(watermarkLabel || '');
  const stamp = `VITARAN | ${refLabel ? refLabel + ' | ' : ''}${formatIstDateTime(new Date())}`;
  ctx.fillText(stamp.slice(0, 75), 10, height - Math.round(barH * 0.3));

  const targetBytes = Math.max(24, Number(targetMaxKb || 90)) * 1024;
  let blob = await canvasToBlob(canvas, 0.72);
  for (const q of [0.58, 0.46]) {
    if (blob.size <= targetBytes) break;
    blob = await canvasToBlob(canvas, q);
  }

  return new Promise((resolve, reject) => {
    const dataReader = new FileReader();
    dataReader.onerror = () => reject(new Error('Failed to encode compressed image'));
    dataReader.onload = () =>
      resolve({
        blob,
        dataUrl: dataReader.result,
        sizeKb: Math.round(blob.size / 1024),
        capturedAt,
        refLabel,
      });
    dataReader.readAsDataURL(blob);
  });
}

export async function compressCameraImage(file, watermarkLabel = '') {
  if (!file || typeof file !== 'object') {
    throw new Error('No image file selected.');
  }
  const mime = String(file.type || '').toLowerCase();
  if (!mime.startsWith('image/') || mime.includes('svg')) {
    throw new Error('Only raster image files (JPEG, PNG, WebP) are allowed.');
  }
  const size = Number(file.size || 0);
  if (size <= 0 || size > 15 * 1024 * 1024) {
    throw new Error('Image file size must be between 1 byte and 15 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format'));
      img.onload = async () => {
        try {
          if (!img.width || !img.height || img.width <= 0 || img.height <= 0) {
            throw new Error('Invalid image dimensions.');
          }
          if (img.width * img.height > 40_000_000) {
            throw new Error('Image resolution exceeds safe 40 MP limit.');
          }
          const scale = Math.min(1, 960 / img.width, 960 / img.height);
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Canvas 2D context unavailable');
          }
          ctx.drawImage(img, 0, 0, width, height);
          resolve(await stampAndCompressCanvas(canvas, width, height, watermarkLabel, 90));
        } catch (err) {
          reject(err);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function compressUploadIfImage(file, watermarkLabel = 'DOC') {
  if (!file || typeof file !== 'object') return { file, compressed: false };
  const mime = String(file.type || '').toLowerCase();
  if (!mime.startsWith('image/') || mime.includes('svg')) {
    return { file, compressed: false };
  }
  const res = await compressCameraImage(file, watermarkLabel);
  const safeBase = String(file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
  const compressedFile =
    typeof File !== 'undefined'
      ? new File([res.blob], `${safeBase}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
      : res.blob;
  return { file: compressedFile, compressed: true, sizeKb: res.sizeKb, dataUrl: res.dataUrl };
}

export async function captureLiveVideoFrame(videoEl, watermarkLabel = 'PROFILE') {
  const vw = videoEl?.videoWidth || 0;
  const vh = videoEl?.videoHeight || 0;
  if (!vw || !vh) throw new Error('Live camera feed not ready yet.');

  const side = Math.min(vw, vh);
  const sx = Math.round((vw - side) / 2);
  const sy = Math.round((vh - side) / 2);
  const outSize = 420;

  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, outSize, outSize);
  return stampAndCompressCanvas(canvas, outSize, outSize, watermarkLabel, 75);
}
