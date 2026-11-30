import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { api } from '../../lib/api';
import {
  AdminMeta,
  AdminArticleRecord,
  SeoStatus,
  SeoAnalysisResponse,
  SeoAssistantStatus,
  ArticleVersionItem,
} from '../../lib/types';
import { InlineLoading } from '../../components/ui/Loading';
import { ErrorState } from '../../components/ui/ErrorState';
import { ImageUpload } from '../../components/ui/ImageUpload';
import RichTextEditor from '../../components/ui/RichTextEditor';
import {
  SeoConsentDialog,
  SeoPreviewDialog,
  SeoStatusBadge,
} from '../../components/seo/SeoDialogs';
import { formatDate } from '../../lib/format';

const CATEGORIES = ['راهنما', 'پارچه', 'استایل', 'فنی', 'اخبار'];

interface ArticleOverrides {
  title?: string;
  slug?: string;
  category?: string;
  excerpt?: string;
  content?: string;
  coverImage?: string | null;
  fabricId?: number | null;
  isPublished?: boolean;
  metaTitle?: string | null;
  metaDescription?: string | null;
  focusKeyword?: string | null;
  seoStatus?: SeoStatus;
  seoScore?: number | null;
}

function hasVisibleText(html: string): boolean {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim().length > 0;
}

function asParagraph(html: string): string {
  const value = html.trim();
  if (!value) return '';
  if (value.startsWith('<')) return value;
  const escaped = value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
  return `<p>${escaped}</p>`;
}

export default function AdminArticleForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const [meta, setMeta] = useState<AdminMeta | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<SeoAssistantStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState('راهنما');
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [fabricId, setFabricId] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [focusKeyword, setFocusKeyword] = useState('');
  const [seoStatus, setSeoStatus] = useState<SeoStatus>('not_analyzed');
  const [seoScore, setSeoScore] = useState<number | null>(null);

  const [consentOpen, setConsentOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<SeoAnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [versions, setVersions] = useState<ArticleVersionItem[]>([]);
  const [restoringId, setRestoringId] = useState<number | null>(null);

  const applyArticle = useCallback((a: AdminArticleRecord) => {
    setTitle(a.title);
    setSlug(a.slug);
    setCategory(a.category ?? 'راهنما');
    setExcerpt(a.excerpt ?? '');
    setContent(a.content ?? '');
    setCoverImage(a.cover_image ?? '');
    setFabricId(a.fabric_id != null ? String(a.fabric_id) : '');
    setIsPublished(Boolean(a.is_published));
    setMetaTitle(a.meta_title ?? '');
    setMetaDescription(a.meta_description ?? '');
    setFocusKeyword(a.focus_keyword ?? '');
    setSeoStatus(a.seo_status ?? 'not_analyzed');
    setSeoScore(a.seo_score ?? null);
  }, []);

  const loadVersions = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.get<{ versions: ArticleVersionItem[] }>(
        `/admin/seo/articles/${id}/versions`
      );
      setVersions(res.data?.versions ?? []);
    } catch {
      setVersions([]);
    }
  }, [id]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [metaRes, statusRes] = await Promise.all([
          api.get<AdminMeta>('/admin/meta'),
          api
            .get<SeoAssistantStatus>('/admin/seo/status')
            .catch(() => null),
        ]);
        setMeta(metaRes.data ?? null);
        setAssistantStatus(
          statusRes?.data ?? { enabled: false, configured: false, model: '' }
        );

        if (id) {
          const res = await api.get<{ article: AdminArticleRecord }>(`/admin/articles/${id}`);
          if (res.data?.article) applyArticle(res.data.article);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'خطا در دریافت اطلاعات');
      } finally {
        setLoading(false);
      }
    })();
  }, [id, applyArticle]);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  const buildPayload = (overrides: ArticleOverrides = {}) => {
    const value = <K extends keyof ArticleOverrides>(key: K, fallback: ArticleOverrides[K]) =>
      overrides[key] !== undefined ? overrides[key] : fallback;

    const rawFabricId = value('fabricId', fabricId ? Number(fabricId) : null);

    return {
      title: (value('title', title) ?? '').trim(),
      slug: (value('slug', slug) ?? '').trim() || undefined,
      category: value('category', category),
      excerpt: value('excerpt', excerpt),
      content: value('content', content),
      coverImage: value('coverImage', coverImage.trim() || null),
      fabricId: rawFabricId ?? null,
      isPublished: value('isPublished', isPublished),
      metaTitle: (value('metaTitle', metaTitle) ?? '').trim() || null,
      metaDescription: (value('metaDescription', metaDescription) ?? '').trim() || null,
      focusKeyword: (value('focusKeyword', focusKeyword) ?? '').trim() || null,
      seoStatus: value('seoStatus', seoStatus),
      seoScore: value('seoScore', seoScore),
    };
  };

  const performSave = async (overrides: ArticleOverrides = {}) => {
    setError(null);
    setNotice(null);
    const payload = buildPayload(overrides);

    if (!payload.title) {
      setError('عنوان الزامی است.');
      return;
    }

    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/admin/articles/${id}`, payload);
      } else {
        await api.post('/admin/articles', payload);
      }
      navigate('/admin/articles');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در ذخیره مقاله');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('عنوان الزامی است.');
      return;
    }

    const assistantReady = Boolean(assistantStatus?.enabled && assistantStatus?.configured);
    if (assistantReady && hasVisibleText(content)) {
      setConsentOpen(true);
      return;
    }

    await performSave();
  };

  const runAnalysis = async () => {
    if (analyzing) return;
    setConsentOpen(false);
    setPreviewOpen(true);
    setAnalyzing(true);
    setAnalysis(null);
    setAnalysisError(null);

    try {
      const res = await api.post<SeoAnalysisResponse>('/admin/seo/analyze', {
        title: title.trim(),
        content,
        excerpt,
        metaTitle: metaTitle.trim() || null,
        metaDescription: metaDescription.trim() || null,
        focusKeyword: focusKeyword.trim() || null,
        slug: slug.trim() || null,
        category,
        fabricId: fabricId ? Number(fabricId) : null,
        articleId: id ? Number(id) : null,
      });
      setAnalysis(res.data ?? null);
      if (!res.data) setAnalysisError('پاسخ تحلیل از سرور دریافت نشد.');
    } catch (e) {
      setAnalysisError(e instanceof Error ? e.message : 'خطا در تحلیل مقاله');
    } finally {
      setAnalyzing(false);
    }
  };

  const acceptSuggestion = async () => {
    if (!analysis || saving) return;
    const optimized = analysis.optimized;

    setTitle(optimized.title);
    setContent(optimized.content);
    setExcerpt(optimized.excerpt);
    setMetaTitle(optimized.metaTitle);
    setMetaDescription(optimized.metaDescription);
    setSlug(optimized.slug);
    setFocusKeyword(optimized.focusKeyword);
    setSeoStatus('approved');
    setSeoScore(analysis.seoScore);
    setPreviewOpen(false);

    await performSave({
      title: optimized.title,
      content: optimized.content,
      excerpt: optimized.excerpt,
      metaTitle: optimized.metaTitle,
      metaDescription: optimized.metaDescription,
      slug: optimized.slug,
      focusKeyword: optimized.focusKeyword,
      seoStatus: 'approved',
      seoScore: analysis.seoScore,
    });
  };

  const rejectSuggestion = async () => {
    if (saving) return;
    setPreviewOpen(false);
    await performSave({
      seoStatus: seoStatus === 'approved' ? 'approved' : 'dismissed',
    });
  };

  const applyField = (
    field: 'title' | 'metaTitle' | 'metaDescription' | 'slug' | 'focusKeyword',
    value: string
  ) => {
    if (field === 'title') setTitle(value);
    else if (field === 'metaTitle') setMetaTitle(value);
    else if (field === 'metaDescription') setMetaDescription(value);
    else if (field === 'slug') setSlug(value);
    else setFocusKeyword(value);
  };

  const appendToContent = (html: string) => {
    const block = asParagraph(html);
    if (!block) return;
    setContent((current) => `${current}${block}`);
    setNotice('بخش انتخاب‌شده به متن مقاله افزوده شد. پس از بررسی، مقاله را ذخیره کنید.');
  };

  const handleRestore = async (version: ArticleVersionItem) => {
    if (!id) return;
    if (!window.confirm(`بازیابی نسخه «${version.title}»؟ نسخه فعلی در تاریخچه حفظ می‌شود.`)) return;
    setRestoringId(version.id);
    setError(null);
    try {
      await api.post(`/admin/seo/articles/${id}/versions/${version.id}/restore`);
      const res = await api.get<{ article: AdminArticleRecord }>(`/admin/articles/${id}`);
      if (res.data?.article) applyArticle(res.data.article);
      await loadVersions();
      setNotice('نسخه قبلی با موفقیت بازیابی شد.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در بازیابی نسخه');
    } finally {
      setRestoringId(null);
    }
  };

  if (loading) return <InlineLoading text="در حال بارگذاری..." />;
  if (!meta) return <ErrorState message={error ?? 'اطلاعات فرم دریافت نشد.'} />;

  const assistantReady = Boolean(assistantStatus?.enabled && assistantStatus?.configured);

  return (
    <div>
      <Helmet>
        <title>{isEdit ? 'ویرایش مقاله' : 'مقاله جدید'} | CAVERO</title>
      </Helmet>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">{isEdit ? 'ویرایش مقاله' : 'مقاله جدید'}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <SeoStatusBadge status={seoStatus} score={seoScore} />
            {focusKeyword && <span className="badge">کلمه کلیدی: {focusKeyword}</span>}
          </div>
        </div>
        <Link to="/admin/articles" className="text-sm text-stone-500 hover:text-black">
          ← بازگشت
        </Link>
      </div>

      {error && <p className="mt-4 bg-red-50 p-3 text-sm text-red-600">{error}</p>}
      {notice && <p className="mt-4 bg-green-50 p-3 text-sm text-green-700">{notice}</p>}

      <form onSubmit={handleSubmit} className="mt-6 space-y-6">
        <div className="card space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">عنوان *</label>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <label className="label">اسلاگ (اختیاری)</label>
              <input
                className="input"
                dir="ltr"
                placeholder="مثلاً navy-suit-guide"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">دسته‌بندی</label>
              <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">پارچه مرتبط (اختیاری)</label>
              <select className="input" value={fabricId} onChange={(e) => setFabricId(e.target.value)}>
                <option value="">هیچ‌کدام</option>
                {meta.fabrics.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>
          </div>

          <ImageUpload
            label="تصویر کاور"
            value={coverImage}
            onChange={setCoverImage}
            hint="می‌توانید تصویر را بکشید و رها کنید یا از دستگاه خود انتخاب کنید."
          />

          <div>
            <label className="label">خلاصه</label>
            <textarea
              className="input min-h-[80px]"
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
            />
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label className="label !mb-0">متن کامل مقاله</label>
              <span className="text-[11px] text-stone-400">بدون نیاز به HTML — ویرایشگر فارسی و راست‌به‌چپ</span>
            </div>
            <RichTextEditor value={content} onChange={setContent} />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} />
            منتشر شود
          </label>
        </div>

        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">دستیار هوشمند SEO</h2>
              <p className="mt-1 text-xs leading-6 text-stone-500">
                تحلیل ساختار، خوانایی، کلمات کلیدی، لینک‌سازی داخلی و متادیتا — بدون تغییر خودکار مقاله.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {assistantStatus?.model && (
                <span className="badge border-stone-200">مدل: {assistantStatus.model}</span>
              )}
              <button
                type="button"
                onClick={runAnalysis}
                disabled={analyzing || !assistantStatus?.configured}
                className="btn-outline !px-4 !py-2.5 !text-xs disabled:opacity-40"
              >
                {analyzing ? 'در حال تحلیل…' : 'تحلیل و پیش‌نمایش نسخه پیشنهادی'}
              </button>
            </div>
          </div>

          {assistantStatus && !assistantStatus.enabled && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-800">
              دستیار SEO در تنظیمات غیرفعال است. برای فعال‌سازی به{' '}
              <Link to="/admin/settings" className="font-bold underline">تنظیمات</Link> بروید.
            </p>
          )}

          {assistantStatus && assistantStatus.enabled && !assistantStatus.configured && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-800">
              سرویس هوش مصنوعی روی سرور تنظیم نشده است. متغیرهای محیطی
              STYLIST_LLM_URL/STYLIST_LLM_KEY یا SEO_LLM_URL/SEO_LLM_KEY را بررسی کنید.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">کلمه کلیدی اصلی (Focus Keyword)</label>
              <input
                className="input"
                value={focusKeyword}
                onChange={(e) => setFocusKeyword(e.target.value)}
                placeholder="مثلاً کت و شلوار سرمه‌ای"
              />
            </div>
            <div className="rounded-xl border border-stone-200 bg-ivory p-3">
              <p className="text-[11px] leading-6 text-stone-500">
                وضعیت سئو: <strong>{seoStatus === 'approved' ? 'تأییدشده' : seoStatus === 'dismissed' ? 'بدون بهینه‌سازی' : seoStatus === 'restored' ? 'بازیابی‌شده' : 'در انتظار تحلیل'}</strong>
                {seoScore != null ? ` • امتیاز ${seoScore} از ۱۰۰` : ''}
              </p>
              <p className="mt-1 text-[11px] leading-6 text-stone-400">
                پیشنهادهای هوش مصنوعی فقط پس از تأیید شما در مقاله ذخیره می‌شوند.
              </p>
            </div>
          </div>
        </div>

        <div className="card space-y-4 p-5">
          <h2 className="font-bold">تنظیمات SEO</h2>
          <div>
            <label className="label">عنوان متا (Meta Title)</label>
            <input className="input" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} />
            <p className="mt-1 text-[11px] text-stone-400">{metaTitle.length} کاراکتر — مناسب ۳۰ تا ۶۰</p>
          </div>
          <div>
            <label className="label">توضیح متا (Meta Description)</label>
            <textarea
              className="input min-h-[70px]"
              value={metaDescription}
              onChange={(e) => setMetaDescription(e.target.value)}
            />
            <p className="mt-1 text-[11px] text-stone-400">{metaDescription.length} کاراکتر — مناسب ۱۲۰ تا ۱۶۰</p>
          </div>
        </div>

        {isEdit && (
          <div className="card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold">تاریخچه نسخه‌ها</h2>
                <p className="mt-1 text-xs text-stone-500">
                  نسخه اصلی، نسخه‌های پیش از ویرایش و نسخه‌های تأییدشده حفظ می‌شوند.
                </p>
              </div>
              <span className="badge">{versions.length} نسخه</span>
            </div>

            {versions.length === 0 ? (
              <p className="text-xs text-stone-400">هنوز نسخه‌ای ثبت نشده است.</p>
            ) : (
              <ul className="space-y-2">
                {versions.map((version) => (
                  <li
                    key={version.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-ivory/60 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="badge border-stone-200 bg-white">
                          {version.version_type === 'original'
                            ? 'نسخه اصلی'
                            : version.version_type === 'approved'
                              ? 'تأییدشده'
                              : version.version_type === 'restored'
                                ? 'بازیابی‌شده'
                                : 'پیش از ویرایش'}
                        </span>
                        <span className="truncate text-xs font-semibold">{version.title}</span>
                        {version.seo_score != null && (
                          <span className="text-[11px] text-stone-400">امتیاز {version.seo_score}</span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-stone-400">
                        {formatDate(version.created_at)}
                        {version.note ? ` • ${version.note}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={restoringId === version.id}
                      onClick={() => handleRestore(version)}
                      className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50"
                    >
                      {restoringId === version.id ? 'در حال بازیابی…' : 'بازیابی این نسخه'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || analyzing} className="btn-primary">
            {saving ? 'در حال ذخیره...' : 'ذخیره مقاله'}
          </button>
          <Link to="/admin/articles" className="btn-ghost">انصراف</Link>
          {assistantReady && (
            <span className="text-[11px] text-stone-400">
              با ذخیره، پنجره انتخاب بهینه‌سازی هوشمند نمایش داده می‌شود.
            </span>
          )}
        </div>
      </form>

      <SeoConsentDialog
        open={consentOpen}
        onConfirm={runAnalysis}
        onDecline={() => {
          setConsentOpen(false);
          void performSave({ seoStatus: seoStatus === 'approved' ? 'approved' : 'dismissed' });
        }}
        configured={Boolean(assistantStatus?.configured)}
        model={assistantStatus?.model ?? ''}
      />

      <SeoPreviewDialog
        open={previewOpen}
        loading={analyzing}
        error={analysisError}
        result={analysis}
        onRetry={runAnalysis}
        onClose={() => setPreviewOpen(false)}
        onAccept={acceptSuggestion}
        onReject={rejectSuggestion}
        onAppendBlock={appendToContent}
        onApplyField={applyField}
        saving={saving}
      />
    </div>
  );
}
