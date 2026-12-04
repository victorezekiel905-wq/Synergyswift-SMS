import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { COMPANY, registeredAddress, SOCIAL } from "@/lib/company";

/** The public site's few menus. "Join a class" is for students with a lesson code: no account needed. */
const NAV: [string, string][] = [["/features", "Features"], ["/tour", "Take a tour"], ["/live/join", "Join a class"]];

/** The logo as on the brand sheet: the mark, then the name in Plex Serif. */
export function Wordmark({ onDark = false, small = false }: { onDark?: boolean; small?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark className={small ? "h-6 w-6" : "h-8 w-8"} onDark={onDark} />
      <span className={`whitespace-nowrap font-serif font-semibold tracking-[-0.01em] ${small ? "text-[15px]" : "text-[17px]"} ${onDark ? "text-white" : "text-navy"}`}>Synergy Swift</span>
    </span>
  );
}

export function SiteHeader({ current }: { current?: string }) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5 sm:gap-8 sm:px-8">
        <Link href="/" aria-label="Synergy Swift home" className="no-underline"><Wordmark /></Link>
        <nav aria-label="Main" className="hidden items-center gap-7 text-[13.5px] text-slate-600 lg:flex">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href} aria-current={current === href ? "page" : undefined}
              className={`no-underline hover:text-navy ${current === href ? "font-medium text-navy" : ""}`}>{label}</Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <Link href="/login" className="btn btn-ghost hidden px-3 text-[13.5px] no-underline sm:inline-flex">Sign in</Link>
          <Link href="/onboard" className="btn bg-navy px-4 text-[13.5px] text-white no-underline hover:bg-brand-900">Sign up</Link>
          {/* Phones: the same menus in a drawer that works without JavaScript. */}
          <details className="ss-menu group relative lg:hidden">
            <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 [&::-webkit-details-marker]:hidden" aria-label="Menu">
              <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M3 6h14M3 10h14M3 14h14" className="group-open:hidden" /><path d="M5 5l10 10M15 5L5 15" className="hidden group-open:block" /></svg>
            </summary>
            <nav aria-label="Main" className="absolute right-0 top-11 w-56 rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-pop">
              {[...NAV, ["/login", "Sign in"] as [string, string]].map(([href, label]) => (
                <Link key={href} href={href} className="block rounded-md px-3 py-2 text-slate-700 no-underline hover:bg-slate-50 hover:text-navy">{label}</Link>
              ))}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const cols: [string, [string, string][]][] = [
    ["Product", [["/features", "Features"], ["/tour", "Take a tour"], ["/guide", "Product guide"], ["/demo", "Book a walk-through"]]],
    ["Schools", [["/onboard", "Sign up your school"], ["/login", "Sign in"]]],
    ["Students and parents", [["/live/join", "Join a class as a guest"], ["/join?as=student", "Student sign-up (with your code)"], ["/signup", "Parent sign-up"], ["/login?as=parent", "Parent sign-in"]]],
    ["Company", [["/company", "Company details"], ["/demo", "Contact us"]]]
  ];
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 text-[13px] sm:px-8 md:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
        <div>
          <Wordmark small />
          <p className="mt-4 max-w-xs leading-relaxed text-slate-500">School management and learning for primary and secondary schools.</p>
          <SocialLinks className="mt-5" />
        </div>
        {cols.map(([title, links]) => (
          <div key={title}>
            <p className="font-medium text-slate-900">{title}</p>
            <ul className="mt-3 space-y-2 text-slate-500">{links.map(([href, label]) => <li key={label}><Link href={href} className="text-slate-500 no-underline hover:text-navy">{label}</Link></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-5 py-6 text-[12px] leading-relaxed text-slate-500 sm:px-8 md:flex-row md:items-center md:justify-between md:gap-6">
          <p>© {new Date().getFullYear()} {COMPANY.legalName}. Registered in {COMPANY.country}, RC {COMPANY.rcNumber}.</p>
          <p>
            Registered office: {registeredAddress}.{" "}
            <Link href="/company" className="text-slate-500 underline-offset-2 hover:text-navy">Company details</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}

/** The brand marks, drawn small and in one colour (they take the text colour). */
const SOCIAL_ICONS: Record<(typeof SOCIAL)[number]["id"], React.ReactNode> = {
  facebook: <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H7.9v3h2.6V21h3z" fill="currentColor" />,
  instagram: <g fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5" /><circle cx="12" cy="12" r="3.8" /><circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" stroke="none" /></g>,
  tiktok: <path d="M16.6 5.8a4.3 4.3 0 0 1-1-2.8h-3v12.2a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.6a5.7 5.7 0 0 0-.8-.1 5.7 5.7 0 1 0 5.7 5.7V9.1a7.3 7.3 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.4-1.6z" fill="currentColor" />,
  linkedin: <g fill="currentColor"><rect x="4" y="9" width="3.4" height="11" rx="0.5" /><circle cx="5.7" cy="5.7" r="2" /><path d="M10 9h3.2v1.6c.5-.9 1.7-1.9 3.6-1.9 3.4 0 4 2.2 4 5.1V20h-3.4v-5.4c0-1.3 0-2.9-1.8-2.9s-2.1 1.4-2.1 2.8V20H10V9z" /></g>
};

/** Synergy Swift on social media: one icon per page, each opening in a new tab. */
export function SocialLinks({ className = "", onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <ul aria-label="Synergy Swift on social media" className={`flex items-center gap-2 ${className}`}>
      {SOCIAL.map(s => (
        <li key={s.id}>
          <a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`${s.label}: ${s.handle}`} title={`${s.label} · ${s.handle}`}
            className={`grid h-9 w-9 place-items-center rounded-full no-underline transition-colors ${onDark ? "bg-white/10 text-white hover:bg-white/20" : "bg-slate-100 text-slate-600 hover:bg-navy hover:text-white"}`}>
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>{SOCIAL_ICONS[s.id]}</svg>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A section heading in the house style: a short muted label, then the serif title. */
export function SectionTitle({ label, title, text, onDark = false }: { label: string; title: string; text?: string; onDark?: boolean }) {
  return (
    <div className="max-w-2xl">
      <p className={`flex items-center gap-3 text-[13px] ${onDark ? "text-brass-300" : "text-brass-700"}`}><span aria-hidden className="h-px w-6 bg-current" />{label}</p>
      <h2 className={`mt-4 font-serif text-[30px] font-semibold leading-[1.15] tracking-[-0.015em] sm:text-[36px] ${onDark ? "text-white" : "text-navy"}`}>{title}</h2>
      {text && <p className={`mt-4 text-[16px] leading-relaxed ${onDark ? "text-white/70" : "text-slate-600"}`}>{text}</p>}
    </div>
  );
}
