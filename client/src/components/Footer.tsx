import { Link } from 'react-router-dom';
import { SITE_TAGLINE, SITE_SUBTITLE } from '../lib/constants';

const QUICK_LINKS = [
  { to: '/shop', label: 'فروشگاه' },
  { to: '/articles', label: 'مقالات' },
  { to: '/size-guide', label: 'راهنمای انتخاب سایز' },
  { to: '/stylist', label: 'استایلیست AI' },
  { to: '/about', label: 'درباره ما' },
];

const ACCOUNT_LINKS = [
  { to: '/account', label: 'پروفایل' },
  { to: '/account/orders', label: 'سفارش‌های من' },
  { to: '/cart', label: 'سبد خرید' },
];

export default function Footer() {
  return (
    <footer className="bg-ink text-stone-400">
      <div className="container-sadra">
        {/* بالا */}
        <div className="grid gap-5 py-6 sm:gap-8 sm:py-12 lg:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-3">
              <img
                src="/logo-mark.svg"
                alt="CAVERO"
                width={40}
                height={40}
                decoding="async"
                className="h-8 w-8 object-cover sm:h-10 sm:w-10"
              />
              <span className="flex flex-col leading-none">
                <span className="text-base font-black tracking-tight text-white sm:text-lg">CAVERO</span>
                <span className="mt-1 hidden text-[9px] font-medium uppercase tracking-[0.3em] text-white/40 sm:block">
                  {SITE_SUBTITLE}
                </span>
              </span>
            </div>
            <p className="mt-4 hidden max-w-sm text-sm leading-6 text-stone-400 sm:block">
              {SITE_TAGLINE}. کت‌وشلوارهای اسلیم‌فیت با پارچه ویسکوز و دوخت ایتالیایی.
            </p>
          </div>

          <div>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white sm:text-[11px] sm:tracking-[0.24em]">دسترسی سریع</h3>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] sm:mt-4 sm:block sm:space-y-2.5 sm:text-sm">
              {QUICK_LINKS.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="text-stone-400 transition-colors duration-300 hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden sm:block">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.24em] text-white">حساب کاربری</h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              {ACCOUNT_LINKS.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="text-stone-400 transition-colors duration-300 hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* پایین */}
        <div className="flex flex-col items-center justify-between gap-2 border-t border-white/10 py-3 text-[10px] tracking-wide text-stone-500 sm:flex-row sm:py-5 sm:text-[11px]">
          <span>© ۱۴۰۴ CAVERO — تمامی حقوق محفوظ است.</span>
          <span className="hidden tracking-[0.2em] sm:inline">فروشگاه اینترنتی کت‌وشلوار مردانه</span>
        </div>
      </div>
    </footer>
  );
}
