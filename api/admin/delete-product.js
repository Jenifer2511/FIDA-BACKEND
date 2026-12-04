import { query } from '../../server/lib/db.js';
import { requireAdmin } from '../../server/lib/auth.js';
import { handleAdminCors } from '../../server/lib/cors.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Vary', 'Origin, Authorization');
  if (handleAdminCors(req, res, ['DELETE', 'OPTIONS'])) return;

  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  if (!requireAdmin(req, res)) return;

  const id = req.query?.id;
  if (typeof id !== 'string' || !id.trim() || id.length > 200) {
    return res.status(400).json({ error: 'A valid product ID is required.' });
  }

  try {
    const result = await query('DELETE FROM products WHERE id = $1 RETURNING id', [id]);
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    return res.status(200).json({ id: result.rows[0].id, deleted: true });
  } catch (error) {
    if (error?.code === 'FIDA_DATABASE_NOT_CONFIGURED' || error?.code === '42P01') {
      return res.status(503).json({ error: 'The product database is unavailable.' });
    }

    console.error('FIDA permanent product deletion failed:', error);
    return res.status(500).json({ error: 'The product could not be permanently deleted.' });
  }
}
