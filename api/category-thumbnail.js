import { query } from '../server/lib/db.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }

  const { id, v } = req.query ?? {};
  if (typeof id !== 'string' || !id || id.length > 200 ||
      typeof v !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)) {
    return res.status(400).end();
  }

  try {
    const { rows } = await query(
      'SELECT thumbnail_data, thumbnail_mime_type FROM categories WHERE id = $1 AND thumbnail_revision = $2',
      [id, v],
    );
    const image = rows[0];
    if (!image?.thumbnail_data || !image.thumbnail_mime_type) return res.status(404).end();

    res.setHeader('Content-Type', image.thumbnail_mime_type);
    res.setHeader('Content-Length', image.thumbnail_data.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(Buffer.from(image.thumbnail_data));
  } catch (error) {
    console.error('FIDA category thumbnail API error:', error);
    return res.status(503).end();
  }
}
