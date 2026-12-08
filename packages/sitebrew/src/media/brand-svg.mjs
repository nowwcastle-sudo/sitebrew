const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[char]).replace(/[\x00-\x1f\x7f]/g, '')
const tint = (value, fallback) => typeof value === 'string' &&
  /^(?:#[\da-f]{3,8}|[a-z]+|(?:oklch|rgb|rgba|hsl)\([\da-z.,% /+-]+\))$/i.test(value) ? value : fallback

export function generateBrandSvg({ motif = 'hero-motif', tokens, brand, label = '' } = {}) {
  const palette = tokens?.[tokens.mode === 'dark' ? 'dark' : 'light'] ?? brand?.colors ?? {}
  const primary = tint(palette.primary, '#245c8a')
  const secondary = tint(palette.secondary, '#d4e2ef')
  const surface = tint(palette.surface, '#f3f7fa')
  const shapes = {
    'hero-motif': '<circle cx="340" cy="135" r="105"/><circle cx="515" cy="222" r="125" opacity=".42"/>',
    'editorial-grid': '<path d="M90 68h192v224H90zm212 0h244v100H302zm0 120h244v104H302z" opacity=".76"/>',
    'brand-wave': '<path d="M0 235Q155 390 325 194T640 115v245H0Z"/><path d="M0 161Q155 322 325 126T640 72" fill="none" stroke="currentColor" stroke-width="2"/>',
  }
  const art = Object.hasOwn(shapes, motif) ? shapes[motif] : shapes['hero-motif']
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img">' +
    (label ? '<title>' + escape(label) + '</title>' : '') +
    '<rect width="640" height="360" fill="' + surface + '"/><circle cx="130" cy="300" r="175" fill="' + secondary +
    '"/><g fill="' + primary + '" color="' + primary + '">' + art + '</g></svg>\n'
}
