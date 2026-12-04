export class ValidationError extends Error {}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

// Validate actual image file signature
function hasValidImageSignature(buffer, mimeType) {
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;
  }

  if (mimeType === 'image/png') {
    return buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      );
  }

  if (mimeType === 'image/webp') {
    return buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP';
  }

  if (mimeType === 'image/gif') {
    const signature = buffer.toString('ascii', 0, 6);
    return signature === 'GIF87a' || signature === 'GIF89a';
  }

  if (mimeType === 'image/avif') {
    const brand = buffer.toString('ascii', 4, 12);
    return buffer.length >= 12 &&
      (brand.startsWith('ftypavif') || brand.startsWith('ftypavis'));
  }

  return false;
}

// Convert uploaded Base64 image into a PostgreSQL Buffer
export function parseImageUpload(body = {}) {
  const encoded = body.imageData;

  if (!encoded) {
    return {
      uploaded: false,
      buffer: null,
      mimeType: null,
    };
  }

  if (typeof encoded !== 'string') {
    throw new ValidationError('Invalid image data.');
  }

  if (encoded.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8) {
    throw new ValidationError('Image must be smaller than 2 MB.');
  }

  if (
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) ||
    encoded.length % 4 !== 0
  ) {
    throw new ValidationError('Invalid Base64 image data.');
  }

  const mimeType = String(
    body.imageMimeType ?? ''
  ).toLowerCase();

  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    throw new ValidationError('Unsupported image format.');
  }

  const buffer = Buffer.from(encoded, 'base64');

  if (buffer.toString('base64') !== encoded) throw new ValidationError('Invalid Base64 image data.');

  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
    throw new ValidationError('Image must be smaller than 2 MB.');
  }

  if (!hasValidImageSignature(buffer, mimeType)) {
    throw new ValidationError('Invalid image file.');
  }

  return {
    uploaded: true,
    buffer,
    mimeType,
  };
}
