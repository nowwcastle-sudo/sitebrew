const linear = (x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
const clamp = (value) => Math.min(1, Math.max(0, value))
const weights = [0.2126, 0.7152, 0.0722]
const named = { black: '#000', white: '#fff', red: '#f00', blue: '#00f', green: '#008000',
  gray: '#808080', grey: '#808080', yellow: '#ff0', navy: '#000080', purple: '#800080', rebeccapurple: '#663399' }

function toLinearRgb(input) {
  if (typeof input !== 'string') return null
  const text = input.trim().toLowerCase()
  const value = Object.hasOwn(named, text) ? named[text] : text
  const hex = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/.exec(value)?.[1]
  if (hex) {
    const pieces = hex.length <= 4 ? [...hex].map((char) => char + char) : hex.match(/../g)
    if (pieces.length === 4 && pieces[3] !== 'ff') return null
    return pieces.slice(0, 3).map((part) => linear(parseInt(part, 16) / 255))
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value)
  if (rgb) {
    const channels = rgb[1].trim().split(/\s*[,/]\s*|\s+/)
    if (channels.length < 3 || channels.length > 4 || (channels[3] && !/^(?:1(?:\.0+)?|100%)$/.test(channels[3]))) return null
    const result = channels.slice(0, 3).map((part) => parseFloat(part) / (part.endsWith('%') ? 100 : 255))
    return result.every(Number.isFinite) ? result.map((channel) => linear(clamp(channel))) : null
  }
  const oklch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)(%?)\s+([+-]?[\d.]+)(deg|rad|turn|grad)?\s*(?:\/\s*(1(?:\.0+)?|100%)\s*)?\)$/.exec(value)
  if (!oklch) return null
  const [, light, lightUnit, chroma, chromaUnit, angle, angleUnit = 'deg'] = oklch
  const L = Number(light) / (lightUnit ? 100 : 1)
  const C = Number(chroma) * (chromaUnit ? 0.004 : 1)
  const h = Number(angle) * { deg: Math.PI / 180, rad: 1, turn: 2 * Math.PI, grad: Math.PI / 200 }[angleUnit]
  if (![L, C, h].every(Number.isFinite)) return null
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(clamp)
}

export function contrastRatio(a, b) {
  const values = [a, b].map(toLinearRgb)
  if (values.some((value) => !value)) return null
  const [x, y] = values.map((rgb) => rgb.reduce((value, channel, i) => value + channel * weights[i], 0))
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
