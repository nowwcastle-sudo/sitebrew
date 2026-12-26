// One definition of "a color Sitebrew can write into CSS", used when a brand is saved and when tokens are built.
export const UNSAFE_CSS = /[;{}<>\\\0\r\n]|javascript\s*:|@import/i
export const CSS_COLOR = /^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|[a-z]+|(?:rgb|rgba|hsl|hsla|hwb|oklch|oklab|lab|lch|color)\([\da-z.,% /+-]+\))$/i

export const isCssColor = (value) => typeof value === 'string' && !UNSAFE_CSS.test(value) && CSS_COLOR.test(value.trim())
export const COLOR_HELP = 'Use #RRGGBB, rgb(), hsl(), oklch() or one CSS color name such as orange (not a phrase like "warm orange").'
