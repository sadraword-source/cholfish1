import sanitizeHtml from 'sanitize-html';

// ============================================================
//  پاک‌سازی محتوای Rich Text مقاله در سمت سرور
//  فقط تگ‌های معنایی مجاز هستند و هر اسکریپت/اتریبیوت خطرناک حذف می‌شود.
// ============================================================

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
];

function safeHref(value: string | undefined): string | null {
  if (!value) return null;
  const href = value.trim();
  if (!href) return null;
  if (/^(https?:|mailto:|tel:)/i.test(href)) return href;
  if (href.startsWith('//')) return null;
  if (href.startsWith('/')) return href;
  return null;
}

function safeImageSrc(value: string | undefined): string | null {
  if (!value) return null;
  const src = value.trim();
  if (!src) return null;
  if (/^https?:\/\//i.test(src)) return src;
  if (src.startsWith('/')) return src;
  return null;
}

/**
 * HTML مقاله را برای ذخیره‌سازی امن آماده می‌کند.
 * تگ‌های معنایی حفظ می‌شوند؛ استایل‌های کپی‌شده از Word و تگ‌های خطرناک حذف می‌شوند.
 */
export function sanitizeArticleHtml(html: string | null | undefined): string {
  if (!html) return '';

  const clean = sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      p: ['style'],
      h1: ['style'],
      h2: ['style'],
      h3: ['style'],
      th: ['colspan', 'rowspan'],
      td: ['colspan', 'rowspan'],
    },
    allowedStyles: {
      '*': {
        'text-align': [/^left$/, /^right$/, /^center$/, /^justify$/],
      },
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      b: 'strong',
      i: 'em',
      strike: 's',
      a: (tagName, attribs) => {
        const href = safeHref(attribs.href);
        if (!href) return { tagName, attribs: {} };
        const isExternal = /^https?:\/\//i.test(href);
        return {
          tagName,
          attribs: {
            ...attribs,
            href,
            rel: isExternal ? 'noopener noreferrer' : attribs.rel ?? '',
            ...(isExternal ? { target: '_blank' } : {}),
          },
        };
      },
      img: (tagName, attribs) => {
        const src = safeImageSrc(attribs.src);
        if (!src) return { tagName: 'span', attribs: {} };
        return {
          tagName,
          attribs: {
            ...attribs,
            src,
            alt: attribs.alt ?? '',
            loading: 'lazy',
          },
        };
      },
    },
    exclusiveFilter: (frame) => {
      if (frame.tag === 'span' && !frame.text.trim() && !frame.mediaChildren.length) return true;
      return false;
    },
  });

  return clean
    .replace(/(<p>\s*(<br\s*\/?>)?\s*<\/p>\s*){3,}/gi, '<p><br></p>')
    .replace(/<p>\s*<\/p>/gi, '')
    .trim();
}

/** متن ساده‌ی مقاله برای شمارش کلمات و تحلیل سئو. */
export function articlePlainText(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ')
    .replace(/&zwnj;/g, '\u200c')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** استخراج مسیرهای داخلی یک HTML (برای جلوگیری از لینک‌سازی ساختگی توسط AI). */
export function internalPathsInHtml(html: string): string[] {
  const paths: string[] = [];
  const regex = /href=["'](\/[^"'#?]*)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    paths.push(match[1]);
  }
  return Array.from(new Set(paths));
}

/**
 * لینک‌های داخلی نامعتبر (که به صفحه‌ای واقعی در فروشگاه اشاره نمی‌کنند) را
 * به متن ساده تبدیل می‌کند تا AI نتواند صفحه‌ی ساختگی بسازد.
 */
export function stripUnknownInternalLinks(html: string, validPaths: Set<string>): string {
  return html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
    const hrefMatch = /href=["']([^"']+)["']/i.exec(attrs);
    const href = hrefMatch?.[1] ?? '';
    if (!href.startsWith('/')) return full;
    const cleanPath = href.split('#')[0].split('?')[0];
    if (validPaths.has(cleanPath)) return full;
    return inner;
  });
}
