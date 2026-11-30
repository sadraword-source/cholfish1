import { db } from '../db/connection.js';

// ============================================================
//  تاریخچه نسخه‌های مقاله
//  «original» = نسخه اولیه، «saved» = نسخه پیش از ویرایش،
//  «approved» = نسخه تأییدشده توسط ادمین، «restored» = نسخه بازیابی‌شده
// ============================================================

export type ArticleVersionType = 'original' | 'saved' | 'approved' | 'restored';

interface ArticleSnapshotRow {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  meta_title: string | null;
  meta_description: string | null;
  focus_keyword: string | null;
  seo_score: number | null;
}

async function loadSnapshot(articleId: number): Promise<ArticleSnapshotRow | undefined> {
  return (await db
    .prepare(`
      SELECT id, title, slug, excerpt, content, meta_title, meta_description, focus_keyword, seo_score
      FROM articles WHERE id = ?
    `)
    .get(articleId)) as unknown as ArticleSnapshotRow | undefined;
}

/** یک نسخه از وضعیت فعلی مقاله در تاریخچه ذخیره می‌کند. */
export async function recordArticleVersion(
  articleId: number,
  versionType: ArticleVersionType,
  note = ''
): Promise<void> {
  const row = await loadSnapshot(articleId);
  if (!row) return;

  await db
    .prepare(`
      INSERT INTO article_versions
        (article_id, version_type, title, slug, excerpt, content, meta_title, meta_description, focus_keyword, seo_score, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      articleId,
      versionType,
      row.title,
      row.slug,
      row.excerpt,
      row.content,
      row.meta_title,
      row.meta_description,
      row.focus_keyword,
      row.seo_score,
      note.slice(0, 255)
    );
}

export async function listArticleVersions(articleId: number): Promise<unknown[]> {
  return db
    .prepare(`
      SELECT id, version_type, title, slug, seo_score, note, created_at
      FROM article_versions
      WHERE article_id = ?
      ORDER BY id DESC
      LIMIT 50
    `)
    .all(articleId);
}
