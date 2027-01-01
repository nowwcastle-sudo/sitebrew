const WORD = '(?:법정\\s*)?(?:공휴일|국경일|명절(?:\\s*연휴)?)|(?:(?:public|bank|national)\\s+)?holidays?|feiertage?'
const CLOSURE = '휴무|휴진|휴업|쉬어요|쉽니다|closed|geschlossen'
const EXCEPT = '제외하고|제외|excluded|except(?:ed)?|ausgenommen'
const LEAD = 'closed|geschlossen|휴무|except(?:ing)?|excluding|excl\\.|ausgenommen|ausser|außer'
const PATTERN = new RegExp(
  `(?:(?<lead>${LEAD})\\s*(?:on|an|am|:|-)?\\s*)?(?<joiner>\\s*(?:[·&]|및|과|와|and)\\s*)?\\(?\\s*(?<word>${WORD})(?:\\s*(?:은|는|도|에는|에도|에|엔))?` +
  `(?:\\s*(?<tail>${CLOSURE}|${EXCEPT}))?\\s*\\)?`, 'gi')
const SEPARATOR = /[,;\n/|•]/

export function splitHoliday(text) {
  const matches = [...String(text).matchAll(PATTERN)]
  if (!matches.length) return { rest: String(text), notes: [] }
  let rest = ''
  let cursor = 0
  const notes = []
  for (const match of matches) {
    const end = match.index + match[0].length
    if (/\d/.test(text.slice(end).split(SEPARATOR)[0])) return { problem: 'holidays have their own hours' }
    const { joiner, word, tail, lead } = match.groups
    const before = text.slice(cursor, match.index)
    const closure = tail && new RegExp(`^(?:${CLOSURE})$`, 'i').test(tail)
    rest += before + (closure && joiner ? ' ' + tail : ' ')
    let note = [lead, word.trim().replace(/\s+/g, ' '), tail].filter(Boolean).join(' ')
    if (!new RegExp(`${LEAD}|${EXCEPT}|${CLOSURE}|쉬`, 'i').test(note)) note = (text.slice(0, match.index).split(SEPARATOR).pop() + match[0] + text.slice(end).split(SEPARATOR)[0]).replace(/\s+/g, ' ').trim()
    notes.push(note)
    cursor = end
  }
  rest += text.slice(cursor)
  return { rest, notes: [...new Set(notes)] }
}
