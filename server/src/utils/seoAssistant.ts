import { db } from '../db/connection.js';
import { AppError } from '../middlewares/errorHandler.js';
import {
  articlePlainText,
  sanitizeArticleHtml,
  stripUnknownInternalLinks,
} from './articleHtml.js';

// ============================================================
//  دستیار هوشمند SEO — تحلیل، پیشنهاد و بهینه‌سازی مقاله
//  از همان سرویس LLM موجود پروژه (STYLIST_LLM_*) استفاده می‌کند.
//  این ماژول هرگز مستقیماً در دیتابیس تغییر ایجاد نمی‌کند؛ فقط پیشنهاد می‌دهد.
// ============================================================

export interface SeoArticleInput {
  title: string;
  content: string;
  excerpt?: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  focusKeyword?: string | null;
  slug?: string | null;
  category?: string | null;
  fabricId?: number | null;
  articleId?: number | null;
}

export interface SeoCheck {
  key: string;
  label: string;
  passed: boolean;
  weight: number;
  detail: string;
}

export interface SeoAnalysis {
  wordCount: number;
  charCount: number;
  paragraphCount: number;
  longParagraphCount: number;
  headingCounts: { h1: number; h2: number; h3: number };
  headings: { level: number; text: string }[];
  keywordDensity: number;
  keywordCount: number;
  titleLength: number;
  metaTitleLength: number;
  metaDescriptionLength: number;
  slugValid: boolean;
  imageCount: number;
  missingAltCount: number;
  internalLinkCount: number;
  avgSentenceLength: number;
  repeatedPhrases: string[];
  score: number;
  status: 'good' | 'needs_work' | 'poor';
  checks: SeoCheck[];
}

export interface InternalLinkSuggestion {
  title: string;
  path: string;
  type: 'product' | 'article' | 'page';
  reason: string;
}

export interface SeoAiSuggestion {
  relatedKeywords: string[];
  headings: { level: number; text: string; note?: string }[];
  readability: string[];
  repetitions: string[];
  internalLinks: InternalLinkSuggestion[];
  imageAlts: { image: string; alt: string }[];
  productRelevance: { score: number; notes: string };
  changes: {
    type: 'title' | 'content' | 'heading' | 'meta' | 'slug' | 'keyword' | 'structure' | 'internal_link' | 'image_alt';
    label: string;
    before: string;
    after: string;
  }[];
  qualityNotes: string[];
  contentRejectedReason: string | null;
}

export interface SeoAnalysisResponse {
  model: string;
  original: {
    title: string;
    content: string;
    excerpt: string;
    metaTitle: string;
    metaDescription: string;
    focusKeyword: string;
    slug: string;
  };
  optimized: {
    title: string;
    content: string;
    excerpt: string;
    metaTitle: string;
    metaDescription: string;
    focusKeyword: string;
    slug: string;
  };
  analysis: { original: SeoAnalysis; optimized: SeoAnalysis };
  suggestions: SeoAiSuggestion;
  seoScore: number;
}

const AI_URL = process.env.SEO_LLM_URL || process.env.STYLIST_LLM_URL || '';
const AI_KEY = process.env.SEO_LLM_KEY || process.env.STYLIST_LLM_KEY || '';
const AI_MODEL = process.env.SEO_LLM_MODEL || process.env.STYLIST_LLM_MODEL || 'gpt-4o-mini';
const AI_TIMEOUT_MS = Number(process.env.SEO_LLM_TIMEOUT_MS ?? 90000);

export function isSeoAssistantConfigured(): boolean {
  return Boolean(AI_URL && AI_KEY);
}

export function seoAssistantModelName(): string {
  return AI_MODEL;
}

const STOP_WORDS = new Set(
  [
    'و',
    'در',
    'به',
    'از',
    'که',
    'این',
    'آن',
    'را',
    'با',
    'برای',
    'است',
    'هست',
    'می',
    'شود',
    'شد',
    'های',
    'ها',
    'یک',
    'هم',
    'یا',
    'تا',
    'بر',
    'اما',
    'اگر',
    'چون',
    'بین',
    'هر',
    'چه',
    'همه',
    'خود',
    'شما',
    'ما',
    'او',
    'آنها',
    'نه',
    'بسیار',
    'نیز',
    'دیگر',
    'روی',
    'همچنین',
    'توان',
    'کرد',
    'کند',
    'کنید',
    'دارد',
    'دارند',
    'باشد',
    'باشند',
    'بود',
    'هستند',
    'the',
    'and',
    'for',
    'with',
    'this',
    'that',
    'from',
    'are',
    'was',
    'were',
  ].map((w) => w)
);

function normalizeFa(text: string): string {
  return text
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(text: string): string[] {
  return normalizeFa(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}\u200c]+/u)
    .map((t) => t.replace(/\u200c/g, ''))
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countOccurrences(text: string, phrase: string): number {
  const keyword = normalizeFa(phrase).toLowerCase();
  if (!keyword) return 0;
  const pattern = keyword
    .split(/\s+/)
    .map(escapeRegExp)
    .join('[\\s\\u200c]+');
  const regex = new RegExp(pattern, 'gi');
  return (normalizeFa(text).toLowerCase().match(regex) ?? []).length;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1)).trim()}…`;
}

function numericTokens(text: string): string[] {
  const normalized = normalizeFa(text);
  const matches = normalized.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return Array.from(new Set(matches));
}

function extractHeadings(html: string): { level: number; text: string }[] {
  const headings: { level: number; text: string }[] = [];
  const regex = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const text = articlePlainText(match[2]);
    if (text) headings.push({ level: Number(match[1]), text });
  }
  return headings;
}

function detectRepeatedPhrases(text: string): string[] {
  const list = tokens(text);
  const counts = new Map<string, number>();

  for (let i = 0; i < list.length; i += 1) {
    for (const size of [1, 2, 3]) {
      if (i + size > list.length) continue;
      const phrase = list.slice(i, i + size).join(' ');
      counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .filter(([phrase, count]) => {
      const words = phrase.split(' ').length;
      if (words === 1) return phrase.length > 3 && count >= 4;
      return count >= 3;
    })
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 6)
    .map(([phrase, count]) => `«${phrase}» ${count} بار تکرار شده است.`);
}

/** تحلیل قطعی و قابل اتکا (بدون AI) برای هر نسخه از مقاله. */
export function analyzeArticle(input: SeoArticleInput): SeoAnalysis {
  const content = sanitizeArticleHtml(input.content);
  const plain = articlePlainText(content);
  const words = plain ? plain.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const title = normalizeFa(input.title ?? '');
  const metaTitle = normalizeFa(input.metaTitle ?? '');
  const metaDescription = normalizeFa(input.metaDescription ?? '');
  const focusKeyword = normalizeFa(input.focusKeyword ?? '');
  const slug = (input.slug ?? '').trim();
  const headings = extractHeadings(content);
  const headingCounts = { h1: 0, h2: 0, h3: 0 };
  headings.forEach((h) => {
    if (h.level === 1) headingCounts.h1 += 1;
    if (h.level === 2) headingCounts.h2 += 1;
    if (h.level === 3) headingCounts.h3 += 1;
  });

  const paragraphs = (content.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) ?? [])
    .map((p) => articlePlainText(p))
    .filter(Boolean);
  const longParagraphCount = paragraphs.filter((p) => p.split(/\s+/).length > 120).length;

  const images = content.match(/<img\b[^>]*>/gi) ?? [];
  const missingAltCount = images.filter((img) => !/\balt=["'][^"']+["']/i.test(img)).length;

  const linkCount = (content.match(/<a\b[^>]*href=["']\/[^"']*["']/gi) ?? []).length;

  const sentences = plain.split(/[.!?؟…]+/).map((s) => s.trim()).filter(Boolean);
  const avgSentenceLength = sentences.length
    ? Math.round(words.length / sentences.length)
    : wordCount;

  const keywordCount = focusKeyword ? countOccurrences(plain, focusKeyword) : 0;
  const keywordDensity = wordCount > 0 ? Number(((keywordCount / wordCount) * 100).toFixed(2)) : 0;

  const titleLength = title.length;
  const metaTitleLength = metaTitle.length;
  const metaDescriptionLength = metaDescription.length;
  const slugValid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);

  const firstChunk = words.slice(0, Math.max(1, Math.ceil(wordCount * 0.1))).join(' ');
  const headingText = headings.map((h) => h.text).join(' ');
  const keywordInTitle = Boolean(focusKeyword) && countOccurrences(title, focusKeyword) > 0;
  const keywordInIntro = Boolean(focusKeyword) && countOccurrences(firstChunk, focusKeyword) > 0;
  const keywordInHeadings = Boolean(focusKeyword) && countOccurrences(headingText, focusKeyword) > 0;

  const checks: SeoCheck[] = [
    {
      key: 'title_length',
      label: 'طول عنوان مقاله',
      passed: titleLength >= 30 && titleLength <= 65,
      weight: 10,
      detail: `${titleLength} کاراکتر (مناسب: ۳۰ تا ۶۵)`,
    },
    {
      key: 'meta_title',
      label: 'Meta Title',
      passed: metaTitleLength >= 30 && metaTitleLength <= 60,
      weight: 8,
      detail: metaTitleLength ? `${metaTitleLength} کاراکتر (مناسب: ۳۰ تا ۶۰)` : 'خالی است',
    },
    {
      key: 'meta_description',
      label: 'Meta Description',
      passed: metaDescriptionLength >= 120 && metaDescriptionLength <= 160,
      weight: 10,
      detail: metaDescriptionLength
        ? `${metaDescriptionLength} کاراکتر (مناسب: ۱۲۰ تا ۱۶۰)`
        : 'خالی است',
    },
    {
      key: 'keyword_title',
      label: 'کلمه کلیدی در عنوان',
      passed: keywordInTitle,
      weight: 10,
      detail: focusKeyword ? (keywordInTitle ? 'موجود است' : 'در عنوان نیست') : 'کلمه کلیدی تعیین نشده',
    },
    {
      key: 'keyword_intro',
      label: 'کلمه کلیدی در ابتدای مقاله',
      passed: keywordInIntro,
      weight: 6,
      detail: focusKeyword ? (keywordInIntro ? 'موجود است' : 'در پاراگراف اول نیست') : 'کلمه کلیدی تعیین نشده',
    },
    {
      key: 'keyword_headings',
      label: 'کلمه کلیدی در تیترها',
      passed: keywordInHeadings,
      weight: 5,
      detail: keywordInHeadings ? 'در تیترها دیده می‌شود' : 'در تیترها نیست',
    },
    {
      key: 'keyword_density',
      label: 'چگالی کلمه کلیدی',
      passed: keywordDensity >= 0.4 && keywordDensity <= 2.5,
      weight: 10,
      detail: `${keywordDensity}٪ (مناسب: ۰٫۴ تا ۲٫۵)`,
    },
    {
      key: 'word_count',
      label: 'طول محتوا',
      passed: wordCount >= 300,
      weight: 10,
      detail: `${wordCount} کلمه`,
    },
    {
      key: 'h2_structure',
      label: 'ساختار تیترها',
      passed: headingCounts.h2 >= 1 && headingCounts.h1 <= 1,
      weight: 6,
      detail: `H1: ${headingCounts.h1}، H2: ${headingCounts.h2}، H3: ${headingCounts.h3}`,
    },
    {
      key: 'paragraphs',
      label: 'پاراگراف‌بندی',
      passed: paragraphs.length > 0 && longParagraphCount === 0,
      weight: 5,
      detail: longParagraphCount
        ? `${longParagraphCount} پاراگراف بیش از حد بلند`
        : `${paragraphs.length} پاراگراف`,
    },
    {
      key: 'image_alt',
      label: 'Alt تصاویر',
      passed: missingAltCount === 0,
      weight: 5,
      detail: images.length
        ? missingAltCount
          ? `${missingAltCount} تصویر بدون Alt`
          : 'همه تصاویر Alt دارند'
        : 'تصویری داخل مقاله نیست',
    },
    {
      key: 'internal_links',
      label: 'لینک‌سازی داخلی',
      passed: linkCount >= 1,
      weight: 6,
      detail: `${linkCount} لینک داخلی`,
    },
    {
      key: 'slug',
      label: 'اسلاگ انگلیسی',
      passed: slugValid,
      weight: 5,
      detail: slugValid ? slug : 'اسلاگ باید انگلیسی و با خط تیره باشد',
    },
    {
      key: 'excerpt',
      label: 'خلاصه مقاله',
      passed: Boolean((input.excerpt ?? '').trim()),
      weight: 4,
      detail: (input.excerpt ?? '').trim() ? 'وجود دارد' : 'خالی است',
    },
  ];

  const score = Math.min(
    100,
    checks.reduce((sum, check) => sum + (check.passed ? check.weight : 0), 0)
  );
  const status: SeoAnalysis['status'] = score >= 80 ? 'good' : score >= 55 ? 'needs_work' : 'poor';

  return {
    wordCount,
    charCount: plain.length,
    paragraphCount: paragraphs.length,
    longParagraphCount,
    headingCounts,
    headings,
    keywordDensity,
    keywordCount,
    titleLength,
    metaTitleLength,
    metaDescriptionLength,
    slugValid,
    imageCount: images.length,
    missingAltCount,
    internalLinkCount: linkCount,
    avgSentenceLength,
    repeatedPhrases: detectRepeatedPhrases(plain),
    score,
    status,
    checks,
  };
}

// ---------------------------------------------------------------------------
//  لینک‌سازی داخلی واقعی بر اساس محصولات و مقالات موجود CAVERO
// ---------------------------------------------------------------------------

interface CatalogProduct {
  id: number;
  name: string;
  slug: string;
  description: string;
  fabric_name: string;
  fit_name: string;
  color: string;
}

interface CatalogArticle {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
}

interface SeoContext {
  products: CatalogProduct[];
  articles: CatalogArticle[];
  fabric: { id: number; name: string; slug: string } | null;
  validPaths: Set<string>;
}

function overlapScore(textTokens: string[], targetTokens: string[]): number {
  if (textTokens.length === 0 || targetTokens.length === 0) return 0;
  const target = new Set(targetTokens);
  return textTokens.filter((token) => target.has(token)).length;
}

async function loadSeoContext(input: SeoArticleInput): Promise<SeoContext> {
  const products = (await db
    .prepare(`
      SELECT p.id, p.name, p.slug, p.description, p.color,
             f.name as fabric_name, ft.name as fit_name
      FROM products p
      JOIN fabrics f ON f.id = p.fabric_id
      JOIN fits ft ON ft.id = p.fit_id
      WHERE p.is_active = 1
      ORDER BY p.is_featured DESC, p.id DESC
      LIMIT 120
    `)
    .all()) as unknown as CatalogProduct[];

  const articles = (await db
    .prepare(`
      SELECT id, title, slug, excerpt
      FROM articles
      WHERE is_published = 1
      ORDER BY published_at DESC
      LIMIT 120
    `)
    .all()) as unknown as CatalogArticle[];

  let fabric: { id: number; name: string; slug: string } | null = null;
  if (input.fabricId) {
    fabric =
      ((await db
        .prepare('SELECT id, name, slug FROM fabrics WHERE id = ?')
        .get(input.fabricId)) as { id: number; name: string; slug: string } | undefined) ?? null;
  }

  const validPaths = new Set<string>([
    '/',
    '/shop',
    '/articles',
    '/stylist',
    '/size-guide',
    '/about',
  ]);
  products.forEach((p) => validPaths.add(`/product/${p.slug}`));
  articles.forEach((a) => validPaths.add(`/articles/${a.slug}`));

  return { products, articles, fabric, validPaths };
}

export function suggestInternalLinks(
  input: SeoArticleInput,
  context: SeoContext
): InternalLinkSuggestion[] {
  const textTokens = tokens(
    [
      input.title,
      input.focusKeyword ?? '',
      input.excerpt ?? '',
      articlePlainText(input.content).slice(0, 1800),
      context.fabric?.name ?? '',
    ].join(' ')
  );

  const suggestions: InternalLinkSuggestion[] = [];

  const scoredProducts = context.products
    .map((p) => {
      const nameScore = overlapScore(textTokens, tokens(p.name)) * 4;
      const fabricScore =
        context.fabric && p.fabric_name === context.fabric.name ? 6 : 0;
      const metaScore = overlapScore(textTokens, tokens(`${p.fabric_name} ${p.fit_name} ${p.color}`));
      const descScore = overlapScore(textTokens, tokens(p.description.slice(0, 300)));
      return {
        product: p,
        score: nameScore + fabricScore + metaScore + descScore,
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  for (const item of scoredProducts) {
    suggestions.push({
      title: item.product.name,
      path: `/product/${item.product.slug}`,
      type: 'product',
      reason: 'محصولی مرتبط با موضوع و کلمات کلیدی این مقاله در فروشگاه موجود است.',
    });
  }

  const scoredArticles = context.articles
    .filter((a) => a.id !== input.articleId)
    .map((a) => ({
      article: a,
      score: overlapScore(textTokens, tokens(`${a.title} ${a.excerpt.slice(0, 200)}`)),
    }))
    .filter((item) => item.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const item of scoredArticles) {
    suggestions.push({
      title: item.article.title,
      path: `/articles/${item.article.slug}`,
      type: 'article',
      reason: 'مقاله‌ای هم‌موضوع در CAVERO وجود دارد که می‌تواند لینک داخلی مفیدی باشد.',
    });
  }

  if (context.fabric) {
    suggestions.push({
      title: `محصولات ${context.fabric.name}`,
      path: `/shop?fabric=${context.fabric.slug}`,
      type: 'page',
      reason: 'صفحه دسته‌بندی محصولات همین پارچه، مقصد لینک داخلی مرتبطی است.',
    });
  }

  return suggestions;
}

// ---------------------------------------------------------------------------
//  فراخوانی LLM موجود پروژه
// ---------------------------------------------------------------------------

interface AiRawResponse {
  relatedKeywords?: unknown;
  headings?: unknown;
  readability?: unknown;
  repetitions?: unknown;
  internalLinks?: unknown;
  imageAlts?: unknown;
  productRelevance?: unknown;
  optimizedTitle?: unknown;
  optimizedContent?: unknown;
  optimizedExcerpt?: unknown;
  metaTitle?: unknown;
  metaDescription?: unknown;
  focusKeyword?: unknown;
  slug?: unknown;
  changes?: unknown;
  qualityNotes?: unknown;
}

function toStringArray(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, max);
}

function parseJsonContent(content: string): AiRawResponse {
  const cleaned = content
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new AppError('پاسخ هوش مصنوعی قابل خواندن نبود. لطفاً دوباره تلاش کنید.', 502);
  }
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as AiRawResponse;
  } catch {
    throw new AppError('پاسخ هوش مصنوعی ساختار JSON معتبری نداشت.', 502);
  }
}

function buildPrompt(
  input: SeoArticleInput,
  localAnalysis: SeoAnalysis,
  context: SeoContext,
  localLinks: InternalLinkSuggestion[]
): string {
  const productContext = context.fabric
    ? context.products.filter((p) => p.fabric_name === context.fabric?.name).slice(0, 12)
    : context.products.slice(0, 12);

  return JSON.stringify({
    مقاله_فعلی: {
      عنوان: input.title,
      خلاصه: input.excerpt ?? '',
      متن_HTML: sanitizeArticleHtml(input.content),
      کلمه_کلیدی_فعلی: input.focusKeyword ?? '',
      عنوان_متا: input.metaTitle ?? '',
      توضیح_متا: input.metaDescription ?? '',
      اسلاگ: input.slug ?? '',
      دسته_بندی: input.category ?? '',
    },
    تحلیل_محلی: {
      تعداد_کلمات: localAnalysis.wordCount,
      چگالی_کلمه_کلیدی: localAnalysis.keywordDensity,
      تیترها: localAnalysis.headings,
      پاراگراف‌های_بلند: localAnalysis.longParagraphCount,
      تکرارها: localAnalysis.repeatedPhrases,
      لینک‌های_داخلی: localAnalysis.internalLinkCount,
      تصاویر_بدون_Alt: localAnalysis.missingAltCount,
      امتیاز_فعلی: localAnalysis.score,
    },
    پارچه_مرتبط: context.fabric,
    محصولات_مرتبط_فروشگاه: productContext.map((p) => ({
      name: p.name,
      path: `/product/${p.slug}`,
      fabric: p.fabric_name,
      fit: p.fit_name,
      color: p.color,
    })),
    مقالات_مرتبط_فروشگاه: context.articles
      .filter((a) => a.id !== input.articleId)
      .slice(0, 15)
      .map((a) => ({ title: a.title, path: `/articles/${a.slug}` })),
    پیشنهاد_لینک_داخلی_سیستم: localLinks,
  });
}

async function callAi(prompt: string): Promise<{ raw: AiRawResponse; model: string }> {
  if (!isSeoAssistantConfigured()) {
    throw new AppError(
      'سرویس هوش مصنوعی روی سرور تنظیم نشده است. متغیرهای STYLIST_LLM_URL/STYLIST_LLM_KEY یا SEO_LLM_URL/SEO_LLM_KEY را بررسی کنید.',
      503
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const response = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI_KEY}` },
      signal: controller.signal,
      body: JSON.stringify({
        model: AI_MODEL,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'تو ویراستار ارشد سئو و محتوای فارسی فروشگاه لوکس کت‌وشلوار مردانه CAVERO هستی. ' +
              'وظیفه‌ات بهینه‌سازی ساختار، خوانایی و سئوی مقاله است، بدون تغییر مفهوم، لحن نویسنده، مشخصات محصول یا ادعاهای تجاری. ' +
              'قواعد الزامی: 1) هیچ اطلاعات، عدد، قیمت، ویژگی محصول، نام برند یا ادعای جدیدی نساز و به محتوا اضافه نکن. ' +
              '2) تمام اعداد و مشخصات موجود در متن اصلی باید در متن بهینه‌شده باقی بمانند. ' +
              '3) مقاله را صرفاً برای افزایش تعداد کلمات طولانی نکن؛ خروجی باید از نظر حجم به متن اصلی نزدیک بماند. ' +
              '4) کلمه کلیدی را طبیعی و حداکثر با چگالی ۲٪ به کار ببر و از Keyword Stuffing پرهیز کن. ' +
              '5) متن باید برای انسان خوانا و مفید باشد؛ اطلاعات مفید را حذف نکن. ' +
              '6) فقط از مسیرهای داخلی داده‌شده برای لینک‌سازی استفاده کن و مسیر جدید نساز. ' +
              '7) خروجی HTML معنایی با تگ‌های p، h2، h3، ul، ol، li، blockquote، strong، em، a و img باشد. ' +
              '8) tیتر H1 فقط اگر در متن اصلی وجود دارد مجاز است؛ در غیر این صورت از H2 و H3 استفاده کن. ' +
              '9) اسلاگ را انگلیسی، کوتاه، lowercase و با خط تیره بساز. ' +
              '10) فقط JSON معتبر و بدون توضیح اضافه برگردان.',
          },
          {
            role: 'user',
            content:
              'مقاله و داده‌های زیر را تحلیل کن و خروجی JSON با کلیدهای دقیقاً زیر برگردان:\n' +
              '{\n' +
              ' "focusKeyword": "کلمه کلیدی اصلی فارسی",\n' +
              ' "relatedKeywords": ["۵ تا ۸ کلمه کلیدی مرتبط فارسی"],\n' +
              ' "optimizedTitle": "عنوان بهینه‌شده",\n' +
              ' "optimizedContent": "کل متن بهینه‌شده به صورت HTML معنایی",\n' +
              ' "optimizedExcerpt": "خلاصه بهینه‌شده",\n' +
              ' "metaTitle": "عنوان متا ۳۰ تا ۶۰ کاراکتر",\n' +
              ' "metaDescription": "توضیح متا ۱۲۰ تا ۱۶۰ کاراکتر",\n' +
              ' "slug": "english-slug",\n' +
              ' "headings": [{"level":2,"text":"تیتر پیشنهادی","note":"دلیل"}],\n' +
              ' "readability": ["پیشنهاد خوانایی"],\n' +
              ' "repetitions": ["تکرارهای غیرضروری و راه‌حل"],\n' +
              ' "internalLinks": [{"title":"عنوان مقصد","path":"/product/slug یا /articles/slug","type":"product|article|page","reason":"دلیل"}],\n' +
              ' "imageAlts": [{"image":"src تصویر","alt":"متن جایگزین پیشنهادی"}],\n' +
              ' "productRelevance": {"score":85,"notes":"میزان ارتباط مقاله با موضوع محصول"}, \n' +
              ' "changes": [{"type":"title|content|heading|meta|slug|keyword|structure|internal_link|image_alt","label":"شرح تغییر","before":"مقدار قبلی","after":"مقدار جدید"}],\n' +
              ' "qualityNotes": ["نکات حفظ کیفیت"]\n' +
              '}\n\n' +
              'داده‌ها:\n' +
              prompt,
          },
        ],
      }),
    });

    if (!response.ok) {
      const status = response.status;
      if (status === 401 || status === 403) {
        throw new AppError('کلید API سرویس هوش مصنوعی نامعتبر است یا دسترسی ندارد.', 502);
      }
      if (status === 429) {
        throw new AppError('سرویس هوش مصنوعی فعلاً شلوغ است. چند لحظه بعد دوباره تلاش کنید.', 502);
      }
      throw new AppError(`سرویس هوش مصنوعی خطا داد (کد ${status}).`, 502);
    }

    const data = (await response.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new AppError('پاسخ خالی از سرویس هوش مصنوعی دریافت شد.', 502);

    return { raw: parseJsonContent(content), model: data.model || AI_MODEL };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AppError('پردازش هوش مصنوعی بیش از حد طول کشید. لطفاً دوباره تلاش کنید.', 504);
    }
    throw new AppError('ارتباط با سرویس هوش مصنوعی برقرار نشد. اتصال شبکه را بررسی کنید.', 502);
  } finally {
    clearTimeout(timer);
  }
}

function safeString(value: unknown, fallback: string, max: number): string {
  if (typeof value !== 'string') return fallback;
  return truncate(value.replace(/\s+/g, ' ').trim(), max);
}

function safeSlug(value: unknown, fallback: string): string {
  const raw = typeof value === 'string' ? value : '';
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 150);
  return slug || fallback;
}

function parseInternalLinks(value: unknown, validPaths: Set<string>): InternalLinkSuggestion[] {
  if (!Array.isArray(value)) return [];
  const result: InternalLinkSuggestion[] = [];
  const seen = new Set<string>();

  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const path = typeof item.path === 'string' ? item.path.split('?')[0].split('#')[0] : '';
    if (!path.startsWith('/') || !validPaths.has(path) || seen.has(path)) continue;
    seen.add(path);
    result.push({
      title: safeString(item.title, path, 160),
      path,
      type: item.type === 'product' || item.type === 'article' ? item.type : 'page',
      reason: safeString(item.reason, 'لینک داخلی مرتبط با موضوع مقاله', 300),
    });
    if (result.length >= 8) break;
  }
  return result;
}

function contentQualityGuard(
  originalHtml: string,
  optimizedHtml: string,
  focusKeyword: string
): string | null {
  const originalText = articlePlainText(originalHtml);
  const optimizedText = articlePlainText(optimizedHtml);
  const originalWords = originalText.split(/\s+/).filter(Boolean).length;
  const optimizedWords = optimizedText.split(/\s+/).filter(Boolean).length;

  if (optimizedWords < 40) return 'متن پیشنهادی بیش از حد کوتاه است و ممکن است اطلاعات مقاله را از بین ببرد.';

  if (originalWords >= 80) {
    if (optimizedWords / originalWords > 1.75) {
      return 'متن پیشنهادی بیش از حد طولانی شده است؛ برای حفظ کیفیت، متن اصلی نگه داشته شد.';
    }
    if (optimizedWords / originalWords < 0.6) {
      return 'متن پیشنهادی بخش قابل توجهی از اطلاعات مقاله را حذف کرده است؛ متن اصلی نگه داشته شد.';
    }
  }

  const originalNumbers = numericTokens(originalText);
  const optimizedNumbers = new Set(numericTokens(optimizedText));
  const missingNumbers = originalNumbers.filter((n) => !optimizedNumbers.has(n));
  if (missingNumbers.length > 0) {
    return 'برخی اعداد یا مشخصات عددی متن اصلی در نسخه پیشنهادی حفظ نشده است؛ متن اصلی نگه داشته شد.';
  }

  const newNumbers = Array.from(optimizedNumbers).filter((n) => !originalNumbers.includes(n));
  if (newNumbers.length > 0) {
    return 'نسخه پیشنهادی اطلاعات عددی جدیدی اضافه کرده است که در متن اصلی وجود ندارد؛ متن اصلی نگه داشته شد.';
  }

  if (focusKeyword) {
    const words = optimizedText.split(/\s+/).filter(Boolean).length;
    const keywordCount = countOccurrences(optimizedText, focusKeyword);
    const density = words > 0 ? (keywordCount / words) * 100 : 0;
    // در متن‌های کوتاه، یک یا دو تکرار طبیعی است؛ سخت‌گیری فقط برای متن‌های بلند اعمال می‌شود.
    if (words >= 120 && keywordCount >= 4 && density > 4) {
      return 'تکرار کلمه کلیدی در نسخه پیشنهادی بیش از حد مجاز (Keyword Stuffing) است؛ متن اصلی نگه داشته شد.';
    }
  }

  return null;
}

export async function analyzeArticleWithAi(input: SeoArticleInput): Promise<SeoAnalysisResponse> {
  const sanitizedOriginal = sanitizeArticleHtml(input.content);
  const originalInput: SeoArticleInput = {
    ...input,
    content: sanitizedOriginal,
    title: articlePlainText(input.title),
    excerpt: articlePlainText(input.excerpt ?? ''),
  };

  const localAnalysis = analyzeArticle(originalInput);
  const context = await loadSeoContext(input);
  const localLinks = suggestInternalLinks(originalInput, context);

  const { raw, model } = await callAi(buildPrompt(originalInput, localAnalysis, context, localLinks));

  let optimizedContent = sanitizeArticleHtml(
    typeof raw.optimizedContent === 'string' ? raw.optimizedContent : ''
  );
  let contentRejectedReason: string | null = null;

  if (!optimizedContent) {
    optimizedContent = sanitizedOriginal;
    contentRejectedReason = 'هوش مصنوعی متن معتبری برنگرداند؛ متن اصلی بدون تغییر نگه داشته شد.';
  } else {
    optimizedContent = stripUnknownInternalLinks(optimizedContent, context.validPaths);
    contentRejectedReason = contentQualityGuard(
      sanitizedOriginal,
      optimizedContent,
      articlePlainText(String(raw.focusKeyword ?? input.focusKeyword ?? ''))
    );
    if (contentRejectedReason) {
      optimizedContent = sanitizedOriginal;
    }
  }

  const original = {
    title: originalInput.title,
    content: sanitizedOriginal,
    excerpt: originalInput.excerpt ?? '',
    metaTitle: (input.metaTitle ?? '').trim(),
    metaDescription: (input.metaDescription ?? '').trim(),
    focusKeyword: (input.focusKeyword ?? '').trim(),
    slug: (input.slug ?? '').trim(),
  };

  const optimized = {
    title: safeString(raw.optimizedTitle, original.title, 255),
    content: optimizedContent,
    excerpt: safeString(raw.optimizedExcerpt, original.excerpt, 1000),
    metaTitle: safeString(raw.metaTitle, original.metaTitle, 255),
    metaDescription: safeString(raw.metaDescription, original.metaDescription, 1000),
    focusKeyword: safeString(raw.focusKeyword, original.focusKeyword, 150),
    slug: safeSlug(raw.slug, original.slug),
  };

  const originalAnalysis = analyzeArticle({ ...originalInput, ...original });
  const optimizedAnalysis = analyzeArticle({
    ...originalInput,
    ...optimized,
    title: optimized.title,
    content: optimized.content,
  });

  const aiLinks = parseInternalLinks(raw.internalLinks, context.validPaths);
  const mergedLinks = [...aiLinks];
  const seenPaths = new Set(aiLinks.map((link) => link.path));
  for (const link of localLinks) {
    if (!seenPaths.has(link.path) && mergedLinks.length < 8) {
      mergedLinks.push(link);
      seenPaths.add(link.path);
    }
  }

  const changes = Array.isArray(raw.changes)
    ? raw.changes
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 15)
        .map((item) => ({
          type: (['title', 'content', 'heading', 'meta', 'slug', 'keyword', 'structure', 'internal_link', 'image_alt'].includes(
            String(item.type)
          )
            ? String(item.type)
            : 'content') as SeoAiSuggestion['changes'][number]['type'],
          label: safeString(item.label, 'تغییر پیشنهادی', 200),
          before: safeString(item.before, '', 600),
          after: safeString(item.after, '', 600),
        }))
    : [];

  const productRelevanceRaw =
    raw.productRelevance && typeof raw.productRelevance === 'object'
      ? (raw.productRelevance as Record<string, unknown>)
      : {};

  const suggestions: SeoAiSuggestion = {
    relatedKeywords: toStringArray(raw.relatedKeywords, 8),
    headings: Array.isArray(raw.headings)
      ? raw.headings
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 12)
          .map((item) => ({
            level: [1, 2, 3].includes(Number(item.level)) ? Number(item.level) : 2,
            text: safeString(item.text, '', 200),
            note: safeString(item.note, '', 300),
          }))
          .filter((item) => item.text)
      : [],
    readability: toStringArray(raw.readability, 8),
    repetitions: toStringArray(raw.repetitions, 8),
    internalLinks: mergedLinks,
    imageAlts: Array.isArray(raw.imageAlts)
      ? raw.imageAlts
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 10)
          .map((item) => ({
            image: safeString(item.image, '', 500),
            alt: safeString(item.alt, '', 255),
          }))
          .filter((item) => item.alt)
      : [],
    productRelevance: {
      score: Math.min(100, Math.max(0, Number(productRelevanceRaw.score) || 0)),
      notes: safeString(productRelevanceRaw.notes, 'ارتباط موضوع مقاله با محصولات فروشگاه بررسی شد.', 500),
    },
    changes,
    qualityNotes: toStringArray(raw.qualityNotes, 8),
    contentRejectedReason,
  };

  return {
    model,
    original,
    optimized,
    analysis: { original: originalAnalysis, optimized: optimizedAnalysis },
    suggestions,
    seoScore: optimizedAnalysis.score,
  };
}
