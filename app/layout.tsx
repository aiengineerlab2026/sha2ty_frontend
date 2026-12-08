import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Alexandria, Geist_Mono, Noto_Naskh_Arabic, Plus_Jakarta_Sans } from "next/font/google";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LocaleProvider, type Locale } from "@/lib/i18n";
import "./globals.css";

// Alexandria is the Arabic interface (its Latin letters too, so mixed text matches); Plus Jakarta Sans is the English
// one, with Alexandria for any Arabic in it. Both are variable fonts (every weight from 400 to 700 in one file), both
// are preloaded on every page, so switching language never waits for a font. Sizes are matched by next/font's
// fallback metrics, so nothing jumps while they load. Stacks per language: globals.css.
const arabic = Alexandria({
  variable: "--font-arabic",
  subsets: ["arabic", "latin"],
  display: "swap",
});

const latin = Plus_Jakarta_Sans({
  variable: "--font-latin",
  subsets: ["latin"],
  display: "swap",
});

// Personalised text on furniture (lib/designs/text.ts TEXT_FONTS): a classic Arabic face, fetched when first used.
const naskh = Noto_Naskh_Arabic({
  variable: "--font-naskh",
  subsets: ["arabic"],
  weight: ["600"],
  preload: false,
});

const mono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false, // code only (admin): not worth a download on every page
});

// The language cookie decides `<html lang>` before paint, so this layout cannot be a static shell.
export const instant = false;

export const metadata: Metadata = {
  title: "sha2ty",
  description: "Vendor studio for interior 3D models.",
};

// One-time: a language saved before the cookie existed is copied across, and the page reloads once if the
// HTML was rendered in the other language. After that the cookie is the source of truth.
const MIGRATE_LANG = `(function(){try{if(/(?:^|; )lang=(ar|en)/.test(document.cookie))return;var s=localStorage.getItem("lang");if(s!=="en"&&s!=="ar")return;document.cookie="lang="+s+"; Path=/; Max-Age=31536000; SameSite=Lax";if(s!==document.documentElement.lang)location.replace(location.pathname+location.search+location.hash);}catch(e){}})();`;

// crypto.randomUUID only exists on HTTPS and localhost; the app's editor opens the site over plain HTTP on the LAN
// (http://192.168.x.x:3000). getRandomValues works everywhere: an RFC 4122 v4 id from it, before any other script.
const UUID_FALLBACK = `(function(){var c=window.crypto;if(!c||c.randomUUID)return;c.randomUUID=function(){var b=c.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;var h=Array.prototype.map.call(b,function(x){return(x+256).toString(16).slice(1)}).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)};})();`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const saved = (await cookies()).get("lang")?.value;
  const locale: Locale = saved === "en" ? "en" : "ar";
  return (
    <html lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className={`${arabic.variable} ${latin.variable} ${naskh.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-slate-50 font-sans text-brand-navy">
        <script dangerouslySetInnerHTML={{ __html: UUID_FALLBACK + MIGRATE_LANG }} />
        <LocaleProvider locale={locale}>
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
