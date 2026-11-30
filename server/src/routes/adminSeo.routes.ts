import { Router } from 'express';
import { db } from '../db/connection.js';
import { authRequired, adminOnly } from '../middlewares/auth.js';
import { AppError } from '../middlewares/errorHandler.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { seoAnalyzeSchema } from '../utils/validators.js';
import { sanitizeArticleHtml } from '../utils/articleHtml.js';
import {
  analyzeArticleWithAi,
  isSeoAssistantConfigured,
  seoAssistantModelName,
} from '../utils/seoAssistant.js';
import { getSeoAssistantEnabled } from '../utils/settings.js';
import { recordArticleVersion } from '../utils/articleVersions.js';
import { slugify } from '../utils/validators.js';

const router = Router();

router.use(authRequired, adminOnly);

function idParam(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('شناسه نامعتبر است.', 400);
  return id;
}

// GET /api/admin/seo/status — وضعیت دستیار هوشمند و اتصال سرویس AI
router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      data: {
        enabled: await getSeoAssistantEnabled(),
        configured: isSeoAssistantConfigured(),
        model: seoAssistantModelName(),
      },
    });
  })
);

// POST /api/admin/seo/analyze — تحلیل و تولید نسخه پیشنهادی (بدون تغییر دیتابیس)
router.post(
  '/analyze',
  asyncHandler(async (req, res) => {
    const input = seoAnalyzeSchema.parse(req.body);
    const result = await analyzeArticleWithAi(input);
    res.json({ success: true, data: result });
  })
);

// GET /api/admin/seo/articles/:id/versions — فهرست نسخه‌های ذخیره‌شده مقاله
router.get(
  '/articles/:id/versions',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id);
    const article = (await db.prepare('SELECT id FROM articles WHERE id = ?').get(id)) as
      | { id: number }
      | undefined;
    if (!article) throw new AppError('مقاله یافت نشد.', 404);

    const versions = await db
      .prepare(`
        SELECT id, version_type, title, slug, seo_score, note, created_at
        FROM article_versions
        WHERE article_id = ?
        ORDER BY id DESC
        LIMIT 50
      `)
      .all(id);

    res.json({ success: true, data: { versions } });
  })
);

// POST /api/admin/seo/articles/:id/versions/:versionId/restore — بازیابی نسخه قبلی
router.post(
  '/articles/:id/versions/:versionId/restore',
  asyncHandler(async (req, res) => {
    const id = idParam(req.params.id);
    const versionId = idParam(req.params.versionId);

    const version = (await db
      .prepare(`
        SELECT * FROM article_versions WHERE id = ? AND article_id = ?
      `)
      .get(versionId, id)) as
      | {
          title: string;
          slug: string;
          excerpt: string;
          content: string;
          meta_title: string | null;
          meta_description: string | null;
          focus_keyword: string | null;
          seo_score: number | null;
        }
      | undefined;
    if (!version) throw new AppError('نسخه موردنظر یافت نشد.', 404);

    const article = (await db.prepare('SELECT id, slug FROM articles WHERE id = ?').get(id)) as
      | { id: number; slug: string }
      | undefined;
    if (!article) throw new AppError('مقاله یافت نشد.', 404);

    // وضعیت فعلی پیش از بازیابی نیز حفظ می‌شود.
    await recordArticleVersion(id, 'saved', 'نسخه پیش از بازیابی');

    // اسلاگ نسخه فقط در صورت آزاد بودن بازیابی می‌شود.
    let slug = article.slug;
    const root = slugify(version.slug || version.title) || 'article';
    if (root !== article.slug) {
      const conflict = (await db.prepare('SELECT id FROM articles WHERE slug = ?').get(root)) as
        | { id: number }
        | undefined;
      if (!conflict || conflict.id === id) slug = root;
    }

    const content = sanitizeArticleHtml(version.content);

    await db
      .prepare(`
        UPDATE articles SET
          title = ?, slug = ?, excerpt = ?, content = ?, meta_title = ?, meta_description = ?,
          focus_keyword = ?, seo_score = ?, seo_status = 'restored'
        WHERE id = ?
      `)
      .run(
        version.title,
        slug,
        version.excerpt,
        content,
        version.meta_title,
        version.meta_description,
        version.focus_keyword,
        version.seo_score,
        id
      );

    await recordArticleVersion(id, 'restored', 'بازیابی نسخه قبلی توسط ادمین');

    res.json({ success: true, message: 'نسخه قبلی بازیابی شد.', data: { id, slug } });
  })
);

export default router;
