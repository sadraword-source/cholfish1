import { useEffect, useRef, useState } from 'react';
import type { ProductImage } from '../../lib/types';
import { toImageUrl } from '../../lib/api';

const COPIES = 4;
const GAP = 12;
const SLIDE_RATIO = 0.82;
const AUTO_SPEED = 38;
const RESUME_DELAY = 3600;
const MIN_SLIDE = 160;
const INERTIA_STOP = 30;
const DRAG_START_INERTIA = 60;

interface MobileProductCarouselProps {
  images: ProductImage[];
  productName: string;
}

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return !window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsMobile(!query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

export default function MobileProductCarousel({ images, productName }: MobileProductCarouselProps) {
  const isMobile = useIsMobile();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [slideWidth, setSlideWidth] = useState(() => {
    if (typeof window === 'undefined') return 300;
    return Math.max(MIN_SLIDE, Math.round((window.innerWidth - 40) * SLIDE_RATIO));
  });

  const count = images.length;
  const multiple = count > 1;

  useEffect(() => {
    if (!multiple || !isMobile) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    const measure = () => {
      const width = viewport.clientWidth;
      if (width <= 0) return;
      const next = Math.max(MIN_SLIDE, Math.round(width * SLIDE_RATIO));
      setSlideWidth((prev) => (prev === next ? prev : next));
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [multiple, isMobile]);

  useEffect(() => {
    if (!multiple || !isMobile || slideWidth <= 0) return;
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return;

    const setWidth = count * (slideWidth + GAP);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let raf: number | null = null;
    let lastTs: number | null = null;
    let resumeTimer: number | null = null;
    let mode: 'auto' | 'drag' | 'inertia' | 'idle' = 'idle';
    let velocity = 0;
    let offset = -2 * setWidth;
    let drag: { startX: number; startOffset: number; lastX: number; lastTs: number } | null = null;

    const wrap = (value: number) =>
      -2 * setWidth + ((((value + 2 * setWidth) % setWidth) + setWidth) % setWidth);

    function render(value: number) {
      offset = wrap(value);
      track!.style.transform = `translate3d(${offset}px, 0, 0)`;
    }

    function stopFrame() {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
      lastTs = null;
    }

    function tick(ts: number) {
      raf = null;
      if (lastTs === null) lastTs = ts;
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;

      if (mode === 'auto') {
        render(offset - AUTO_SPEED * dt);
        raf = requestAnimationFrame(tick);
        return;
      }

      if (mode === 'inertia') {
        render(offset + velocity * dt);
        velocity *= Math.pow(0.04, dt);
        if (Math.abs(velocity) < INERTIA_STOP) {
          mode = 'idle';
          stopFrame();
          scheduleResume();
          return;
        }
        raf = requestAnimationFrame(tick);
      }
    }

    function scheduleResume(delay = RESUME_DELAY) {
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      if (reduceMotion || mode === 'auto') return;
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        if (drag) return;
        mode = 'auto';
        lastTs = null;
        if (raf === null) raf = requestAnimationFrame(tick);
      }, delay);
    }

    function onPointerDown(event: PointerEvent) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
        resumeTimer = null;
      }
      stopFrame();
      mode = 'drag';
      velocity = 0;
      drag = {
        startX: event.clientX,
        startOffset: offset,
        lastX: event.clientX,
        lastTs: performance.now(),
      };
      try {
        viewport!.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
    }

    function onPointerMove(event: PointerEvent) {
      if (!drag) return;
      const now = performance.now();
      const dt = Math.max(now - drag.lastTs, 1);
      velocity = ((event.clientX - drag.lastX) / dt) * 1000;
      drag.lastX = event.clientX;
      drag.lastTs = now;
      render(drag.startOffset + (event.clientX - drag.startX));
    }

    function endDrag() {
      if (!drag) return;
      const releaseVelocity = velocity;
      drag = null;

      if (Math.abs(releaseVelocity) > DRAG_START_INERTIA) {
        mode = 'inertia';
        velocity = releaseVelocity;
        stopFrame();
        raf = requestAnimationFrame(tick);
        return;
      }

      mode = 'idle';
      stopFrame();
      scheduleResume();
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stopFrame();
        mode = 'idle';
        if (resumeTimer !== null) {
          window.clearTimeout(resumeTimer);
          resumeTimer = null;
        }
        return;
      }
      scheduleResume(600);
    }

    let intersection: IntersectionObserver | null = null;
    function onIntersection(entries: IntersectionObserverEntry[]) {
      const visible = entries.some((entry) => entry.isIntersecting);
      if (!visible) {
        if (mode === 'auto') {
          stopFrame();
          mode = 'idle';
        }
        return;
      }
      if (!document.hidden) scheduleResume(500);
    }

    render(offset);

    viewport.addEventListener('pointerdown', onPointerDown);
    viewport.addEventListener('pointermove', onPointerMove);
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('lostpointercapture', endDrag);
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (typeof IntersectionObserver !== 'undefined') {
      intersection = new IntersectionObserver(onIntersection, { threshold: 0.1 });
      intersection.observe(viewport);
    }

    scheduleResume(700);

    return () => {
      stopFrame();
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      intersection?.disconnect();
      viewport.removeEventListener('pointerdown', onPointerDown);
      viewport.removeEventListener('pointermove', onPointerMove);
      viewport.removeEventListener('pointerup', endDrag);
      viewport.removeEventListener('pointercancel', endDrag);
      viewport.removeEventListener('lostpointercapture', endDrag);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [multiple, isMobile, slideWidth, count]);

  if (!isMobile) return null;

  if (!multiple) {
    const image = images[0];
    return (
      <div className="overflow-hidden bg-stone-100">
        <img
          src={toImageUrl(image?.url)}
          alt={image ? `${productName} — ${image.alt || 'نمای محصول'}` : productName}
          width={800}
          height={1000}
          decoding="async"
          className="aspect-[4/5] w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      ref={viewportRef}
      dir="ltr"
      role="region"
      aria-roledescription="carousel"
      aria-label={`گالری تصاویر ${productName}`}
      className="relative overflow-hidden bg-stone-100"
      style={{ touchAction: 'pan-y' }}
    >
      <div ref={trackRef} className="flex select-none will-change-transform" style={{ gap: `${GAP}px` }}>
        {Array.from({ length: COPIES }).flatMap((_, copy) =>
          images.map((image, index) => (
            <div
              key={`${copy}-${image.id}-${index}`}
              className="shrink-0 bg-stone-100"
              style={{ width: `${slideWidth}px` }}
              aria-hidden={copy === 2 ? undefined : true}
            >
              <img
                src={toImageUrl(image.url)}
                alt={`${productName} — ${image.alt || 'نمای محصول'}`}
                width={800}
                height={1000}
                decoding="async"
                draggable={false}
                className="aspect-[4/5] w-full select-none object-cover"
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
