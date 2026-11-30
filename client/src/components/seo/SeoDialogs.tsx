import { useEffect, useMemo, useState } from 'react';
import { SeoAnalysisResponse, SeoAnalysis, SeoCheck } from '../../lib/types';

function ModalShell({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/60 p-0 sm:items-center sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        className={`max-h-[94vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl ${
          wide ? 'max-w-6xl' : 'max-w-xl'
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-ink" />
  );
}

function scoreColor(score: number): string {
  if (score >= 80) return 'text-green-700 bg-green-50 border-green-200';
  if (score >= 55) return 'text-amber-700 bg-amber-50 border-amber-200';
  return 'text-red-700 bg-red-50 border-red-200';
}

export function SeoStatusBadge({ status, score }: { status: string; score?: number | null }) {
  const labels: Record<string, string> = {
    not_analyzed: 'تحلیل نشده',
    analyzed: 'تحلیل‌شده',
    approved: 'تأییدشده',
    dismissed: 'بدون بهینه‌سازی',
    restored: 'بازیابی‌شده',
  };
  const classes: Record<string, string> = {
    not_analyzed: 'bg-stone-100 text-stone-600 border-stone-200',
    analyzed: 'bg-blue-50 text-blue-700 border-blue-200',
    approved: 'bg-green-50 text-green-700 border-green-200',
    dismissed: 'bg-amber-50 text-amber-700 border-amber-200',
    restored: 'bg-purple-50 text-purple-700 border-purple-200',
  };
  return (
    <span className={`badge border ${classes[status] ?? classes.not_analyzed}`}>
      {labels[status] ?? status}
      {typeof score === 'number' ? ` • ${score}/۱۰۰` : ''}
    </span>
  );
}

export function SeoConsentDialog({
  open,
  onConfirm,
  onDecline,
  configured,
  model,
}: {
  open: boolean;
  onConfirm: () => void;
  onDecline: () => void;
  configured: boolean;
  model: string;
}) {
  if (!open) return null;
  return (
    <ModalShell>
      <div className="p-6 sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-lg text-white">
            ✦
          </div>
          <div>
            <p className="eyebrow">دستیار هوشمند CAVERO</p>
            <h2 className="mt-2 text-xl font-black leading-relaxed text-ink">
              محتوای شما آماده است.
            </h2>
          </div>
        </div>

        <p className="mt-5 text-sm leading-8 text-stone-600">
          دستیار هوشمند CAVERO می‌تواند مقاله را از نظر ساختار، خوانایی و استانداردهای SEO
          بهینه‌سازی کند. آیا مایل هستید نسخه پیشنهادی را مشاهده کنید؟
        </p>

        <div className="mt-4 rounded-xl border border-stone-200 bg-ivory p-4 text-xs leading-6 text-stone-500">
          تا زمانی که شما تأیید نکنید، هیچ تغییری در مقاله اصلی ایجاد نمی‌شود. نسخه پیشنهادی
          فقط برای مقایسه نمایش داده می‌شود.
        </div>

        {!configured && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-800">
            سرویس هوش مصنوعی روی سرور تنظیم نشده است. می‌توانید از نسخه فعلی استفاده کنید یا با
            مدیر سرور برای تنظیم کلید API تماس بگیرید.
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
          <button
            type="button"
            onClick={onConfirm}
            disabled={!configured}
            className="btn-primary flex-1 !py-3 disabled:opacity-40"
          >
            بله، مقاله را بهینه‌سازی کن
          </button>
          <button type="button" onClick={onDecline} className="btn-outline flex-1 !py-3">
            خیر، از نسخه فعلی استفاده می‌کنم
          </button>
        </div>

        <p className="mt-4 text-center text-[11px] text-stone-400">
          مدل سرویس: {model || '—'} • تغییرات فقط پس از تأیید نهایی ذخیره می‌شوند
        </p>
      </div>
    </ModalShell>
  );
}

function BlockComparison({ original, optimized }: { original: string; optimized: string }) {
  const blocks = useMemo(() => {
    const parser = new DOMParser();
    const toBlocks = (html: string) => {
      const doc = parser.parseFromString(html || '', 'text/html');
      return Array.from(doc.body.children).map((el) => ({
        html: el.outerHTML,
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      }));
    };
    const before = toBlocks(original);
    const after = toBlocks(optimized);
    const beforeTexts = new Set(before.map((b) => b.text).filter(Boolean));
    const afterTexts = new Set(after.map((b) => b.text).filter(Boolean));
    return {
      before: before.map((b) => ({ ...b, changed: Boolean(b.text) && !afterTexts.has(b.text) })),
      after: after.map((b) => ({ ...b, changed: Boolean(b.text) && !beforeTexts.has(b.text) })),
    };
  }, [original, optimized]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-stone-200 bg-white">
        <div className="border-b border-stone-100 px-4 py-3">
          <p className="text-xs font-bold text-stone-500">نسخه اصلی (بدون تغییر)</p>
        </div>
        <div className="max-h-[46vh] space-y-2 overflow-y-auto p-4">
          {blocks.before.map((block, index) => (
            <div
              key={`${index}-${block.text.slice(0, 20)}`}
              className={`article-content rounded-lg px-2 py-1 ${
                block.changed ? 'bg-red-50/70 ring-1 ring-red-100' : ''
              }`}
              dangerouslySetInnerHTML={{ __html: block.html }}
            />
          ))}
          {blocks.before.length === 0 && <p className="text-xs text-stone-400">متنی وجود ندارد.</p>}
        </div>
      </div>

      <div className="rounded-2xl border border-green-200 bg-white">
        <div className="border-b border-green-100 bg-green-50/60 px-4 py-3">
          <p className="text-xs font-bold text-green-800">نسخه پیشنهادی هوش مصنوعی</p>
        </div>
        <div className="max-h-[46vh] space-y-2 overflow-y-auto p-4">
          {blocks.after.map((block, index) => (
            <div
              key={`${index}-${block.text.slice(0, 20)}`}
              className={`article-content rounded-lg px-2 py-1 ${
                block.changed ? 'bg-green-50/80 ring-1 ring-green-200' : ''
              }`}
              dangerouslySetInnerHTML={{ __html: block.html }}
            />
          ))}
          {blocks.after.length === 0 && <p className="text-xs text-stone-400">متنی وجود ندارد.</p>}
        </div>
      </div>
    </div>
  );
}

function CheckList({ title, analysis }: { title: string; analysis: SeoAnalysis }) {
  return (
    <div className="rounded-2xl border border-stone-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-stone-600">{title}</p>
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${scoreColor(analysis.score)}`}>
          {analysis.score}/۱۰۰
        </span>
      </div>
      <ul className="mt-3 space-y-2">
        {analysis.checks.map((check: SeoCheck) => (
          <li key={check.key} className="flex items-start gap-2 text-[11px] leading-5">
            <span className={check.passed ? 'text-green-600' : 'text-red-500'}>
              {check.passed ? '✓' : '✕'}
            </span>
            <span className="flex-1 text-stone-600">
              {check.label}
              <span className="mr-1 text-stone-400">— {check.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SeoPreviewDialog({
  open,
  loading,
  error,
  result,
  onRetry,
  onClose,
  onAccept,
  onReject,
  onAppendBlock,
  onApplyField,
  saving,
}: {
  open: boolean;
  loading: boolean;
  error: string | null;
  result: SeoAnalysisResponse | null;
  onRetry: () => void;
  onClose: () => void;
  onAccept: () => void;
  onReject: () => void;
  onAppendBlock: (html: string) => void;
  onApplyField: (field: 'title' | 'metaTitle' | 'metaDescription' | 'slug' | 'focusKeyword', value: string) => void;
  saving: boolean;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [tab, setTab] = useState<'compare' | 'suggestions' | 'checks'>('compare');

  if (!open) return null;

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  };

  return (
    <ModalShell wide>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-7">
        <div>
          <p className="eyebrow">پیش‌نمایش بهینه‌سازی</p>
          <h2 className="mt-1 text-lg font-black">نسخه اصلی و پیشنهادی در کنار هم</h2>
        </div>
        <div className="flex items-center gap-2">
          {result && <SeoStatusBadge status="analyzed" score={result.seoScore} />}
          <button type="button" onClick={onClose} className="btn-ghost !px-3 !py-2 !text-xs">
            بستن
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-7">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
            <Spinner />
            <p className="text-sm font-semibold text-ink">دستیار هوشمند در حال تحلیل مقاله است…</p>
            <p className="text-xs text-stone-500">ساختار، خوانایی، کلمات کلیدی و لینک‌های داخلی بررسی می‌شوند.</p>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-center">
            <p className="text-sm font-bold text-red-700">تحلیل انجام نشد</p>
            <p className="mt-2 text-xs leading-6 text-red-600">{error}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button type="button" onClick={onRetry} className="btn-primary !px-4 !py-2 !text-xs">
                تلاش دوباره
              </button>
              <button type="button" onClick={onClose} className="btn-outline !px-4 !py-2 !text-xs">
                بازگشت بدون تغییر
              </button>
            </div>
          </div>
        )}

        {!loading && !error && result && (
          <>
            <div className="mb-5 flex flex-wrap gap-2">
              {(
                [
                  ['compare', 'مقایسه نسخه‌ها'],
                  ['suggestions', 'پیشنهادهای سئو'],
                  ['checks', 'جزئیات بررسی'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                    tab === key
                      ? 'border-ink bg-ink text-white'
                      : 'border-stone-200 text-stone-600 hover:border-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {result.suggestions.contentRejectedReason && (
              <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-800">
                <strong className="ml-1">محافظت از کیفیت محتوا:</strong>
                {result.suggestions.contentRejectedReason}
                <span className="mr-1">پیشنهادهای عنوان، متا و لینک‌سازی همچنان قابل استفاده هستند.</span>
              </div>
            )}

            {tab === 'compare' && (
              <>
                <BlockComparison original={result.original.content} optimized={result.optimized.content} />

                <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    {
                      key: 'title' as const,
                      label: 'عنوان مقاله',
                      before: result.original.title,
                      after: result.optimized.title,
                    },
                    {
                      key: 'metaTitle' as const,
                      label: 'Meta Title',
                      before: result.original.metaTitle,
                      after: result.optimized.metaTitle,
                    },
                    {
                      key: 'metaDescription' as const,
                      label: 'Meta Description',
                      before: result.original.metaDescription,
                      after: result.optimized.metaDescription,
                    },
                    {
                      key: 'slug' as const,
                      label: 'URL Slug',
                      before: result.original.slug,
                      after: result.optimized.slug,
                    },
                  ].map((field) => (
                    <div key={field.key} className="rounded-xl border border-stone-200 p-3">
                      <p className="text-[11px] font-bold text-stone-500">{field.label}</p>
                      {field.before && (
                        <p className="mt-2 text-[11px] leading-5 text-stone-400 line-through">{field.before}</p>
                      )}
                      <p className="mt-1 text-xs font-medium leading-6 text-ink" dir={field.key === 'slug' ? 'ltr' : undefined}>
                        {field.after || '—'}
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => onApplyField(field.key, field.after)}
                          className="text-[11px] font-semibold text-green-700 hover:underline"
                        >
                          اعمال در فرم
                        </button>
                        <button
                          type="button"
                          onClick={() => copy(field.after)}
                          className="text-[11px] text-stone-500 hover:text-ink"
                        >
                          {copied === field.after ? 'کپی شد' : 'کپی'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3 rounded-xl border border-stone-200 p-3">
                  <p className="text-[11px] font-bold text-stone-500">کلمه کلیدی پیشنهادی</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="badge border-gold/40 bg-gold/10 text-gold-dark">
                      {result.optimized.focusKeyword || '—'}
                    </span>
                    {result.suggestions.relatedKeywords.map((keyword) => (
                      <span key={keyword} className="badge">
                        {keyword}
                      </span>
                    ))}
                    {result.optimized.focusKeyword && (
                      <button
                        type="button"
                        onClick={() => onApplyField('focusKeyword', result.optimized.focusKeyword)}
                        className="mr-auto text-[11px] font-semibold text-green-700 hover:underline"
                      >
                        اعمال کلمه کلیدی
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {tab === 'suggestions' && (
              <div className="space-y-4">
                {result.suggestions.changes.length > 0 && (
                  <div className="rounded-2xl border border-stone-200 p-4">
                    <p className="text-sm font-bold">تغییرات مهم پیشنهادی</p>
                    <ul className="mt-3 space-y-3">
                      {result.suggestions.changes.map((change, index) => (
                        <li key={`${change.label}-${index}`} className="rounded-xl bg-ivory p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-ink">{change.label}</span>
                            <div className="flex items-center gap-2">
                              {change.after && (
                                <button
                                  type="button"
                                  onClick={() => copy(change.after)}
                                  className="text-[11px] text-stone-500 hover:text-ink"
                                >
                                  {copied === change.after ? 'کپی شد' : 'کپی'}
                                </button>
                              )}
                              {(change.type === 'content' ||
                                change.type === 'heading' ||
                                change.type === 'structure') &&
                                change.after && (
                                  <button
                                    type="button"
                                    onClick={() => onAppendBlock(change.after)}
                                    className="text-[11px] font-semibold text-green-700 hover:underline"
                                  >
                                    افزودن به مقاله
                                  </button>
                                )}
                            </div>
                          </div>
                          {change.before && (
                            <p className="mt-2 text-[11px] leading-5 text-stone-400 line-through">{change.before}</p>
                          )}
                          {change.after && (
                            <p className="mt-1 text-[11px] leading-6 text-stone-700">{change.after}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl border border-stone-200 p-4">
                    <p className="text-sm font-bold">ساختار تیترها</p>
                    <ul className="mt-3 space-y-2 text-xs leading-6 text-stone-600">
                      {result.suggestions.headings.map((heading, index) => (
                        <li key={`${heading.text}-${index}`}>
                          <span className="badge ml-1 border-stone-200">H{heading.level}</span>
                          {heading.text}
                          {heading.note && <span className="block text-[11px] text-stone-400">{heading.note}</span>}
                        </li>
                      ))}
                      {result.suggestions.headings.length === 0 && (
                        <li className="text-stone-400">پیشنهاد خاصی برای تیترها وجود ندارد.</li>
                      )}
                    </ul>
                  </div>

                  <div className="rounded-2xl border border-stone-200 p-4">
                    <p className="text-sm font-bold">خوانایی و تکرارها</p>
                    <ul className="mt-3 space-y-2 text-xs leading-6 text-stone-600">
                      {[...result.suggestions.readability, ...result.suggestions.repetitions].map((item, index) => (
                        <li key={`${item}-${index}`}>• {item}</li>
                      ))}
                      {result.suggestions.readability.length + result.suggestions.repetitions.length === 0 && (
                        <li className="text-stone-400">مورد قابل توجهی یافت نشد.</li>
                      )}
                    </ul>
                  </div>

                  <div className="rounded-2xl border border-stone-200 p-4">
                    <p className="text-sm font-bold">لینک‌سازی داخلی CAVERO</p>
                    <ul className="mt-3 space-y-2">
                      {result.suggestions.internalLinks.map((link) => (
                        <li key={link.path} className="rounded-lg bg-ivory p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink">{link.title}</span>
                            <span className="badge border-stone-200">
                              {link.type === 'product' ? 'محصول' : link.type === 'article' ? 'مقاله' : 'صفحه'}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-stone-400" dir="ltr">{link.path}</p>
                          <p className="mt-1 text-[11px] leading-5 text-stone-500">{link.reason}</p>
                          <div className="mt-2 flex gap-3">
                            <button
                              type="button"
                              onClick={() => copy(link.path)}
                              className="text-[11px] text-stone-500 hover:text-ink"
                            >
                              {copied === link.path ? 'کپی شد' : 'کپی مسیر'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAppendBlock(
                                  `<p><a href="${link.path}">${link.title}</a></p>`
                                )
                              }
                              className="text-[11px] font-semibold text-green-700 hover:underline"
                            >
                              افزودن به مقاله
                            </button>
                          </div>
                        </li>
                      ))}
                      {result.suggestions.internalLinks.length === 0 && (
                        <li className="text-xs text-stone-400">لینک داخلی مرتبطی پیدا نشد.</li>
                      )}
                    </ul>
                  </div>

                  <div className="rounded-2xl border border-stone-200 p-4">
                    <p className="text-sm font-bold">ارتباط با محصول</p>
                    <div className="mt-3 flex items-center gap-3">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${scoreColor(result.suggestions.productRelevance.score)}`}>
                        {result.suggestions.productRelevance.score}/۱۰۰
                      </span>
                      <p className="flex-1 text-xs leading-6 text-stone-600">
                        {result.suggestions.productRelevance.notes}
                      </p>
                    </div>
                    {result.suggestions.imageAlts.length > 0 && (
                      <div className="mt-4">
                        <p className="text-xs font-bold text-stone-600">Alt پیشنهادی تصاویر</p>
                        <ul className="mt-2 space-y-1 text-[11px] leading-5 text-stone-500">
                          {result.suggestions.imageAlts.map((item, index) => (
                            <li key={`${item.image}-${index}`}>
                              <span dir="ltr" className="block text-stone-400">{item.image}</span>
                              {item.alt}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {result.suggestions.qualityNotes.length > 0 && (
                  <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
                    <p className="text-sm font-bold text-blue-900">نکات حفظ کیفیت محتوا</p>
                    <ul className="mt-2 space-y-1 text-xs leading-6 text-blue-800">
                      {result.suggestions.qualityNotes.map((note, index) => (
                        <li key={`${note}-${index}`}>• {note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {tab === 'checks' && (
              <div className="grid gap-4 lg:grid-cols-2">
                <CheckList title="وضعیت نسخه اصلی" analysis={result.analysis.original} />
                <CheckList title="وضعیت نسخه پیشنهادی" analysis={result.analysis.optimized} />
              </div>
            )}

            <div className="sticky bottom-0 mt-6 flex flex-col gap-2 border-t border-stone-200 bg-white/95 py-4 backdrop-blur sm:flex-row-reverse">
              <button
                type="button"
                onClick={onAccept}
                disabled={saving}
                className="btn-primary flex-1 !py-3"
              >
                {saving ? 'در حال ذخیره…' : 'تأیید نسخه پیشنهادی و ذخیره'}
              </button>
              <button type="button" onClick={onReject} disabled={saving} className="btn-outline flex-1 !py-3">
                رد پیشنهاد و ذخیره نسخه اصلی
              </button>
            </div>
            <p className="text-center text-[11px] text-stone-400">
              تا پیش از تأیید، محتوای فرم شما تغییری نکرده است. با «اعمال در فرم» می‌توانید فقط بخشی از پیشنهادها را به‌صورت دستی وارد کنید.
            </p>
          </>
        )}
      </div>
    </ModalShell>
  );
}
