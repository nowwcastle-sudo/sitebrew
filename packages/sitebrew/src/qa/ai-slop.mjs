const phrases = [
  '혁신적인 솔루션', '최고의 파트너', '게임 체인저', 'revolutionize', 'unleash the power', 'elevate your',
]
const threeCards = /\b(?:grid-cols-3|data-sb-columns=["']3["']|grid-template-columns\s*:\s*repeat\(\s*3\s*,)/i

export function inspectAiSlop({ sections = [], renderedTexts = [], html = '', css = '', locale = '' } = {}) {
  const content = [html.replace(/<(style|script)\b[^>]*>[^]*?<\/\1\s*>/gi, '').replace(/<[^>]+>/g, ' '),
    ...renderedTexts].join(' ').normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
  const matchedPhrases = phrases.filter((phrase) => content.includes(phrase))
  let previous = false
  let consecutiveCardGrids = 0
  for (const section of sections) {
    const props = section.props ?? {}
    const markup = section.html ?? ''
    const classes = [section.componentId, props.className, markup].join(' ')
    const cards = props.cards ?? (/card|grid/i.test(classes) ? props.items : null)
    const current = (Array.isArray(cards) && (Number(props.columns) === 3 ||
      (cards.length === 3 && /grid|cards/i.test(classes)))) || threeCards.test(classes)
    if (previous && current) consecutiveCardGrids++
    previous = current
  }
  const keepAllMissing = /^ko/i.test(locale) && !/\bword-break\s*:\s*keep-all\b/i.test(css)
  return { matchedPhrases, consecutiveCardGrids, keepAllMissing,
    clean: !matchedPhrases.length && consecutiveCardGrids === 0 && !keepAllMissing }
}
