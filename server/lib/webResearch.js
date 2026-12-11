// Reads public information about a company: its own website and recent news headlines.
import { fetchText } from './http.js';

export function htmlToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function metaDescription(html) {
  const m = String(html).match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
    || String(html).match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  return m ? m[1].trim() : '';
}

function pageTitle(html) {
  const m = String(html).match(/<title[^>]*>([^<]+)<\/title>/i);
  return m ? htmlToText(m[1]) : '';
}

// Returns a short text sample of the company's home page and about page.
export async function readCompanySite(domain) {
  if (!domain) return null;
  const out = { url: `https://${domain}`, title: '', description: '', text: '' };
  try {
    const html = await fetchText(out.url);
    out.title = pageTitle(html);
    out.description = metaDescription(html);
    out.text = htmlToText(html).slice(0, 2500);
  } catch (err) {
    out.error = err.message;
    return out;
  }
  for (const pathName of ['/about', '/about-us']) {
    try {
      const html = await fetchText(`${out.url}${pathName}`, { timeoutMs: 8000 });
      out.about = htmlToText(html).slice(0, 1500);
      break;
    } catch {
      // Many sites have no about page; that is fine.
    }
  }
  return out;
}

// Recent news headlines from Google News RSS. No key needed.
export async function recentNews(company, { limit = 5 } = {}) {
  if (!company) return [];
  const q = encodeURIComponent(`"${company}" when:90d`);
  try {
    const xml = await fetchText(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, { timeoutMs: 10000 });
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, limit);
    return items.map(([, item]) => ({
      title: htmlToText((item.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''),
      date: ((item.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '').trim(),
      source: htmlToText((item.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || ''),
    }));
  } catch {
    return [];
  }
}
