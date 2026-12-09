export const koreanFontCdn = Object.freeze({
  Pretendard: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.css',
  'Pretendard Variable': 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css',
  SUIT: 'https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2/fonts/static/woff2/SUIT.css',
  'SUIT Variable': 'https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2/fonts/variable/woff2/SUIT-Variable.css',
})

const jsDelivr = new Set(Object.values(koreanFontCdn))
export const isFontCdnUrl = (url) => typeof url === 'string' &&
  (jsDelivr.has(url) || /^https:\/\/fonts\.googleapis\.com\/css2\?family=[\w+:%@;,.-]+&display=swap$/.test(url))
