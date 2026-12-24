// Holidays are not days of the week: a business may close on them, open on them or follow a calendar sitebrew does not have.
// So a holiday note never becomes open or closed hours. It is taken out of the text the week is read from and kept as the
// owner's own words, shown beside the week. Holidays with their own hours ("공휴일 10:00–14:00") are not guessed at.
const WORD = '(?:법정\\s*)?(?:공휴일|국경일|명절(?:\\s*연휴)?)|(?:(?:public|bank|national)\\s+)?holidays?|feiertage?'
const CLOSURE = '휴무|휴진|휴업|쉬어요|쉽니다|closed|geschlossen'
const EXCEPT = '제외하고|제외|excluded|except(?:ed)?|ausgenommen'
const PATTERN = new RegExp(
  `(?<joiner>\\s*(?:[·&]|및|과|와|and)\\s*)?\\(?\\s*(?<word>${WORD})(?:\\s*(?:은|는|도|에는|에도|에|엔))?` +
  `(?:\\s*(?<tail>${CLOSURE}|${EXCEPT}))?\\s*\\)?`, 'gi')
const SEPARATOR = /[,;\n/|•]/

// { rest, notes } or { problem }. `rest` is the hours text without the holiday words; `notes` are the owner's words about them.
export function splitHoliday(text) {
  const matches = [...String(text).matchAll(PATTERN)]
  if (!matches.length) return { rest: String(text), notes: [] }
  let rest = ''
  let cursor = 0
  const notes = []
  for (const match of matches) {
    const end = match.index + match[0].length
    if (/\d/.test(text.slice(end).split(SEPARATOR)[0])) return { problem: 'holidays have their own hours' }
    const { joiner, word, tail } = match.groups
    const before = text.slice(cursor, match.index)
    const closure = tail && new RegExp(`^(?:${CLOSURE})$`, 'i').test(tail)
    // "일요일·공휴일 휴무" keeps "휴무" for Sunday. A clause that is only about holidays ("공휴일 휴무") leaves nothing behind.
    rest += before + (closure && joiner ? ' ' + tail : ' ')
    notes.push(word.trim().replace(/\s+/g, ' ') + (tail ? ' ' + tail : ''))
    cursor = end
  }
  rest += text.slice(cursor)
  return { rest, notes: [...new Set(notes)] }
}
