import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { api, toImageUrl } from '../../lib/api';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
}

function cleanPastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  doc
    .querySelectorAll('style, script, meta, link, title, xml, o\\:p, w\\:sdt, w\\:sdtcontent')
    .forEach((node) => node.remove());

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const comments: Comment[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode as Comment);
  comments.forEach((comment) => comment.remove());

  doc.body.querySelectorAll('*').forEach((element) => {
    Array.from(element.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      if (['class', 'style', 'lang', 'dir', 'xmlns', 'xmlns:o', 'xmlns:w', 'mso-list'].includes(name)) {
        element.removeAttribute(attr.name);
      }
    });
  });

  return doc.body.innerHTML;
}

function isSafeUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:|tel:|\/)/i.test(url.trim());
}

export default function RichTextEditor({
  value,
  onChange,
  placeholder = 'متن مقاله را اینجا بنویسید…',
  minHeightClass = 'min-h-[360px]',
}: RichTextEditorProps) {
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [imageDialog, setImageDialog] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const editor = useEditor({
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
        },
        underline: {},
        code: false,
        codeBlock: false,
      }),
      Image.configure({
        inline: false,
        allowBase64: false,
        HTMLAttributes: { loading: 'lazy' },
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: {
        class: `rich-editor-content article-content ${minHeightClass}`,
        dir: 'rtl',
        lang: 'fa',
        spellcheck: 'true',
      },
      transformPastedHTML: cleanPastedHtml,
    },
    onUpdate: ({ editor: current }) => {
      const html = current.getHTML();
      valueRef.current = html;
      onChangeRef.current(html);
    },
  });

  useEffect(() => {
    if (!editor) return;
    const current = editor.getHTML();
    if (value !== current) {
      editor.commands.setContent(value || '', { emitUpdate: false });
    }
  }, [editor, value]);

  if (!editor) {
    return <div className="h-40 animate-pulse rounded-xl border border-stone-200 bg-stone-50" />;
  }

  const run = (fn: () => void) => (event: React.MouseEvent) => {
    event.preventDefault();
    fn();
  };

  const openLinkDialog = () => {
    const current = editor.getAttributes('link').href as string | undefined;
    setLinkUrl(current ?? '');
    setLinkOpen(true);
  };

  const applyLink = () => {
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!isSafeUrl(url)) {
      setError('آدرس لینک باید با http، https، mailto یا / شروع شود.');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    setError(null);
    setLinkOpen(false);
  };

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('فقط فایل تصویری قابل انتخاب است.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await api.upload<{ url: string }>('/admin/upload', form);
      const url = res.data?.url;
      if (!url) throw new Error('آدرس تصویر دریافت نشد.');
      setImageDialog({ src: toImageUrl(url), alt: '' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در بارگذاری تصویر');
    } finally {
      setUploading(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const insertImage = () => {
    if (!imageDialog) return;
    editor
      .chain()
      .focus()
      .setImage({ src: imageDialog.src, alt: imageDialog.alt.trim() })
      .run();
    setImageDialog(null);
  };

  const buttonClass = (active: boolean) =>
    `rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
      active ? 'bg-ink text-white' : 'text-stone-600 hover:bg-stone-100'
    }`;

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center gap-1 border-b border-stone-200 bg-stone-50/70 p-2">
        <button type="button" className={buttonClass(editor.isActive('bold'))} title="درشت" onClick={run(() => editor.chain().focus().toggleBold().run())}>
          B
        </button>
        <button type="button" className={buttonClass(editor.isActive('italic'))} title="مورب" onClick={run(() => editor.chain().focus().toggleItalic().run())}>
          I
        </button>
        <button type="button" className={buttonClass(editor.isActive('underline'))} title="زیرخط" onClick={run(() => editor.chain().focus().toggleUnderline().run())}>
          U
        </button>
        <button type="button" className={buttonClass(editor.isActive('strike'))} title="خط‌خورده" onClick={run(() => editor.chain().focus().toggleStrike().run())}>
          S
        </button>

        <span className="mx-1 h-5 w-px bg-stone-200" />

        <button type="button" className={buttonClass(editor.isActive('paragraph'))} title="پاراگراف" onClick={run(() => editor.chain().focus().setParagraph().run())}>
          پاراگراف
        </button>
        <button type="button" className={buttonClass(editor.isActive('heading', { level: 1 }))} title="تیتر ۱" onClick={run(() => editor.chain().focus().toggleHeading({ level: 1 }).run())}>
          H1
        </button>
        <button type="button" className={buttonClass(editor.isActive('heading', { level: 2 }))} title="تیتر ۲" onClick={run(() => editor.chain().focus().toggleHeading({ level: 2 }).run())}>
          H2
        </button>
        <button type="button" className={buttonClass(editor.isActive('heading', { level: 3 }))} title="تیتر ۳" onClick={run(() => editor.chain().focus().toggleHeading({ level: 3 }).run())}>
          H3
        </button>

        <span className="mx-1 h-5 w-px bg-stone-200" />

        <button type="button" className={buttonClass(editor.isActive('bulletList'))} title="لیست نقطه‌ای" onClick={run(() => editor.chain().focus().toggleBulletList().run())}>
          • لیست
        </button>
        <button type="button" className={buttonClass(editor.isActive('orderedList'))} title="لیست شماره‌دار" onClick={run(() => editor.chain().focus().toggleOrderedList().run())}>
          ۱. لیست
        </button>
        <button type="button" className={buttonClass(editor.isActive('blockquote'))} title="نقل‌قول" onClick={run(() => editor.chain().focus().toggleBlockquote().run())}>
          ❝ نقل‌قول
        </button>
        <button type="button" className={buttonClass(false)} title="خط افقی" onClick={run(() => editor.chain().focus().setHorizontalRule().run())}>
          ―
        </button>

        <span className="mx-1 h-5 w-px bg-stone-200" />

        <button type="button" className={buttonClass(editor.isActive('link'))} title="لینک" onClick={run(openLinkDialog)}>
          لینک
        </button>
        <button
          type="button"
          className={buttonClass(false)}
          title="تصویر"
          disabled={uploading}
          onClick={run(() => imageInputRef.current?.click())}
        >
          {uploading ? '...' : 'تصویر'}
        </button>

        <span className="mx-1 h-5 w-px bg-stone-200" />

        <button type="button" className={buttonClass(editor.isActive({ textAlign: 'right' }))} title="راست‌چین" onClick={run(() => editor.chain().focus().setTextAlign('right').run())}>
          ⟵
        </button>
        <button type="button" className={buttonClass(editor.isActive({ textAlign: 'center' }))} title="وسط‌چین" onClick={run(() => editor.chain().focus().setTextAlign('center').run())}>
          ↔
        </button>
        <button type="button" className={buttonClass(editor.isActive({ textAlign: 'left' }))} title="چپ‌چین" onClick={run(() => editor.chain().focus().setTextAlign('left').run())}>
          ⟶
        </button>

        <span className="mx-1 h-5 w-px bg-stone-200" />

        <button type="button" className={buttonClass(false)} title="واگرد" onClick={run(() => editor.chain().focus().undo().run())}>
          ↶
        </button>
        <button type="button" className={buttonClass(false)} title="ازنو" onClick={run(() => editor.chain().focus().redo().run())}>
          ↷
        </button>
        <button
          type="button"
          className={`${buttonClass(false)} mr-auto`}
          title="حذف قالب‌بندی"
          onClick={run(() => editor.chain().focus().unsetAllMarks().clearNodes().run())}
        >
          پاک‌سازی قالب
        </button>
      </div>

      {linkOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white p-2">
          <input
            autoFocus
            dir="ltr"
            className="input !w-auto flex-1 !py-2 text-xs"
            placeholder="https://… یا /articles/…"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              }
              if (e.key === 'Escape') setLinkOpen(false);
            }}
          />
          <button type="button" className="btn-primary !px-4 !py-2 !text-xs" onClick={applyLink}>
            اعمال
          </button>
          {editor.isActive('link') && (
            <button
              type="button"
              className="btn-ghost !px-2 !py-2 !text-xs"
              onClick={() => {
                editor.chain().focus().unsetLink().run();
                setLinkOpen(false);
              }}
            >
              حذف لینک
            </button>
          )}
          <button type="button" className="btn-ghost !px-2 !py-2 !text-xs" onClick={() => setLinkOpen(false)}>
            بستن
          </button>
        </div>
      )}

      {imageDialog && (
        <div className="flex flex-wrap items-end gap-2 border-b border-stone-200 bg-ivory p-3">
          <div className="flex-1">
            <label className="label">متن جایگزین تصویر (Alt) — برای سئو مهم است</label>
            <input
              autoFocus
              className="input !py-2 text-xs"
              placeholder="مثلاً کت‌وشلوار سرمه‌ای اسلیم فیت"
              value={imageDialog.alt}
              onChange={(e) => setImageDialog({ ...imageDialog, alt: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  insertImage();
                }
                if (e.key === 'Escape') setImageDialog(null);
              }}
            />
          </div>
          <img
            src={imageDialog.src}
            alt=""
            width={48}
            height={48}
            decoding="async"
            className="h-12 w-12 border border-stone-200 object-cover"
          />
          <button type="button" className="btn-primary !px-4 !py-2 !text-xs" onClick={insertImage}>
            افزودن تصویر
          </button>
          <button type="button" className="btn-ghost !px-2 !py-2 !text-xs" onClick={() => setImageDialog(null)}>
            انصراف
          </button>
        </div>
      )}

      <EditorContent editor={editor} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-3 py-2 text-[11px] text-stone-400">
        <span>می‌توانید متن را از Word یا مرورگر کپی و در اینجا Paste کنید؛ قالب‌های اضافی پاک می‌شوند.</span>
        <span>
          {editor.getText().split(/\s+/).filter(Boolean).length.toLocaleString('fa-IR')} کلمه
        </span>
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleImageFile(e.target.files?.[0])}
      />

      {error && <p className="border-t border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}
