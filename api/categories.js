import { randomUUID } from 'node:crypto';
import { query } from '../server/lib/db.js';
import { requireAdmin } from '../server/lib/auth.js';
import { handleAdminCors } from '../server/lib/cors.js';
import { parseImageUpload, ValidationError } from '../server/lib/image-upload.js';

const VALID_PARENTS = new Set(['women', 'accessories']);
const ALLOWED_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];

function formatCategory({ thumbnail_revision: revision, ...category }) {
  return {
    ...category,
    thumbnail: revision
      ? `/api/category-thumbnail?id=${encodeURIComponent(category.id)}&v=${encodeURIComponent(revision)}`
      : null,
  };
}

function thumbnailUpdate(thumbnail) {
  if (thumbnail === undefined) return { change: false, data: null, mimeType: null, revision: null };
  if (thumbnail === null) return { change: true, data: null, mimeType: null, revision: null };
  const image = parseImageUpload(thumbnail);
  if (!image.uploaded) throw new ValidationError('Choose a valid category thumbnail.');
  return { change: true, data: image.buffer, mimeType: image.mimeType, revision: randomUUID() };
}

function isReservedRootName(name) {
  const normalised = name.toLowerCase().replace(/[’']/g, '').trim();
  return ['collections', 'women wear', 'womens wear', 'accessories'].includes(normalised);
}

function validateCategory(name, parent, res) {
  if (!name || name.length > 100) {
    res.status(400).json({
      error: 'Category name is required and must be 100 characters or fewer.',
    });
    return false;
  }

  if (isReservedRootName(name)) {
    res.status(400).json({
      error: 'Choose a name for a subcategory, not one of the main sections.',
    });
    return false;
  }

  if (!VALID_PARENTS.has(parent)) {
    res.status(400).json({
      error: 'Choose Women’s Wear or Accessories as the parent category.',
    });
    return false;
  }

  return true;
}

async function categoryExists(name, excludeId = '') {
  const result = await query(
    `SELECT 1
     FROM categories
     WHERE lower(name) = lower($1)
       AND id <> $2
     LIMIT 1`,
    [name, excludeId]
  );
  return Boolean(result.rowCount);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (handleAdminCors(req, res, ALLOWED_METHODS)) {
    return;
  }

  res.setHeader('Vary', 'Origin, Authorization');

  try {
    if (req.method === 'GET') {
      const result = await query(
        `SELECT c.id, c.name, c.parent, c.created_at, c.thumbnail_revision,
                COUNT(p.id)::int AS product_count
         FROM categories c
         LEFT JOIN products p ON lower(p.category) = lower(c.name)
         GROUP BY c.id
         ORDER BY c.parent, c.name`
      );
      return res.status(200).json(result.rows.map(formatCategory));
    }

    if (!['POST', 'PUT', 'DELETE'].includes(req.method)) {
      res.setHeader('Allow', ALLOWED_METHODS.join(', '));
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    if (!requireAdmin(req, res)) {
      return;
    }

    if (req.method === 'DELETE') {
      const id = String(req.query?.id ?? req.body?.id ?? '').trim();
      if (!id || id.length > 200) {
        return res.status(400).json({ error: 'A valid category ID is required.' });
      }

      const result = await query(
        `DELETE FROM categories c
         WHERE c.id = $1
           AND NOT EXISTS (
             SELECT 1
             FROM products p
             WHERE lower(p.category) = lower(c.name)
           )
         RETURNING c.id, c.name`,
        [id]
      );

      if (result.rowCount) {
        return res.status(200).json({ ok: true, category: result.rows[0] });
      }

      const existing = await query(
        `SELECT c.id, COUNT(p.id)::int AS product_count
         FROM categories c
         LEFT JOIN products p ON lower(p.category) = lower(c.name)
         WHERE c.id = $1
         GROUP BY c.id`,
        [id]
      );

      if (!existing.rowCount) {
        return res.status(404).json({ error: 'Category not found.' });
      }

      return res.status(409).json({
        error: 'Move all products to another category before deleting this category.',
      });
    }

    const name = String(req.body?.name ?? '').trim();
    const parent = String(req.body?.parent ?? '').trim();
    if (!validateCategory(name, parent, res)) return;
    const thumbnail = thumbnailUpdate(req.body?.thumbnail);

    if (req.method === 'POST') {
      if (await categoryExists(name)) {
        return res.status(409).json({
          error: 'A category with this name already exists.',
        });
      }

      const result = await query(
        `INSERT INTO categories (id, name, parent, thumbnail_data, thumbnail_mime_type, thumbnail_revision)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, parent, created_at, thumbnail_revision, 0::int AS product_count`,
        [randomUUID(), name, parent, thumbnail.data, thumbnail.mimeType, thumbnail.revision]
      );

      return res.status(201).json(formatCategory(result.rows[0]));
    }

    const id = String(req.query?.id ?? req.body?.id ?? '').trim();
    if (!id || id.length > 200) {
      return res.status(400).json({ error: 'A valid category ID is required.' });
    }

    if (await categoryExists(name, id)) {
      return res.status(409).json({
        error: 'A category with this name already exists.',
      });
    }

    const result = await query(
      `WITH original AS MATERIALIZED (
         SELECT id, name
         FROM categories
         WHERE id = $1
         FOR UPDATE
       ),
       updated AS (
         UPDATE categories c
         SET name = $2,
             parent = $3,
             thumbnail_data = CASE WHEN $4::boolean THEN $5::bytea ELSE c.thumbnail_data END,
             thumbnail_mime_type = CASE WHEN $4::boolean THEN $6::text ELSE c.thumbnail_mime_type END,
             thumbnail_revision = CASE WHEN $4::boolean THEN $7::uuid ELSE c.thumbnail_revision END
         FROM original o
         WHERE c.id = o.id
         RETURNING c.id, c.name, c.parent, c.created_at, c.thumbnail_revision
       ),
       products_updated AS (
         UPDATE products p
         SET category = updated.name, updated_at = NOW()
         FROM original o, updated
         WHERE o.name IS DISTINCT FROM updated.name
           AND lower(p.category) = lower(o.name)
         RETURNING p.id
       )
       SELECT updated.*,
              CASE WHEN o.name IS DISTINCT FROM updated.name
                THEN (SELECT COUNT(*)::int FROM products_updated)
                ELSE (SELECT COUNT(*)::int FROM products p WHERE lower(p.category) = lower(o.name))
              END AS product_count
       FROM updated JOIN original o ON o.id = updated.id`,
      [id, name, parent, thumbnail.change, thumbnail.data, thumbnail.mimeType, thumbnail.revision]
    );

    if (!result.rowCount) {
      return res.status(404).json({ error: 'Category not found.' });
    }

    return res.status(200).json(formatCategory(result.rows[0]));
  } catch (error) {
    if (error instanceof ValidationError) {
      return res.status(400).json({ error: error.message });
    }

    if (error?.code === '42703') {
      return res.status(503).json({ error: 'Category thumbnails are not set up. Run the category thumbnail migration.' });
    }

    if (error?.code === 'FIDA_DATABASE_NOT_CONFIGURED') {
      return res.status(503).json({ error: 'DATABASE_URL is not configured.' });
    }

    if (error?.code === '42P01') {
      return res.status(503).json({
        error: 'Category storage is not initialized. Run the category migration.',
      });
    }

    if (error?.code === '23505') {
      return res.status(409).json({
        error: 'A category with this name already exists.',
      });
    }

    console.error('FIDA categories API error:', error);
    return res.status(500).json({
      error: 'The category request could not be completed.',
    });
  }
}
