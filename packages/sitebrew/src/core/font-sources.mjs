export const koreanFontCdn = Object.freeze({
  Pretendard: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.css',
  'Pretendard Variable': 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css',
  SUIT: 'https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2/fonts/static/woff2/SUIT.css',
  'SUIT Variable': 'https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2/fonts/variable/woff2/SUIT-Variable.css',
})

const jsDelivr = new Map(Object.entries(koreanFontCdn).map(([family, url]) => [url, family]))
const PRETENDARD_CDN = /^https:\/\/cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard(?:-gov)?(?:@[a-z0-9._-]+)?\/dist\/web\/([a-z0-9._\/-]+)\.css$/i
const SUIT_CDN = /^https:\/\/cdn\.jsdelivr\.net\/gh\/sun-typeface\/SUIT(?:@[a-z0-9._-]+)?\/fonts\/([a-z0-9._\/-]+)\.css$/i
const GOOGLE_FONTS_CDN = /^https:\/\/fonts\.googleapis\.com\/css2?\?family=[\w+:%@;,.-]+(?:&family=[\w+:%@;,.-]+)*(?:&display=(?:swap|auto|block|fallback|optional))?$/

export function koreanFontFamilyFromCdnUrl(url) {
  if (typeof url !== 'string') return null
  if (jsDelivr.has(url)) return jsDelivr.get(url)
  if (/[?#\\\s]|\.\.|\/\//.test(url.slice(8))) return null
  const pretendard = PRETENDARD_CDN.exec(url)
  if (pretendard) {
    if (/(?:^|\/)\.(?:\/|$)/.test(pretendard[1])) return null
    return /variable/i.test(pretendard[1]) ? 'Pretendard Variable' : 'Pretendard'
  }
  const suit = SUIT_CDN.exec(url)
  if (suit) {
    if (/(?:^|\/)\.(?:\/|$)/.test(suit[1])) return null
    return /variable/i.test(suit[1]) ? 'SUIT Variable' : 'SUIT'
  }
  return null
}

export const isFontCdnUrl = (url) => typeof url === 'string' &&
  (Boolean(koreanFontFamilyFromCdnUrl(url)) || GOOGLE_FONTS_CDN.test(url))
