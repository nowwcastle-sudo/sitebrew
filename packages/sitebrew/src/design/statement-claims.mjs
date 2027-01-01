const SPLIT = /(?<=[.!?。])\s+|\n/

const USE_LIMIT = /(?:에만|으로만|만을? 위해서?)\s*(?:쓰|쓰이|쓸|사용|이용|활용)|\bonly (?:to|for) (?:reply|replying|respond|answer|contact|get back)\b|\b(?:used?|use (?:it|them|my [a-z]+(?: and [a-z]+)?)) (?:only|solely) (?:to|for)\b|\bsolely (?:to|for) (?:reply|respond|answer|contact)/i
const NOTICE = /(?:시작|작업|착수|진행)[^.。!?]{0,14}(?:알려|말씀|안내)\s*(?:드리|드립|드릴|해\s*드)|(?:미리|먼저)\s*(?:알려|말씀|안내해?)\s*(?:드리|드립|드릴)|\bwe(?:'ll| will) (?:say so|tell you|let you know|notify you|inform you)\b/i
const DELIVERED = /(?:이메일|메일)(?:로|으로)\s*(?:바로\s*)?(?:(?:전달|전송|발송)(?:됩니다|돼요|되어요)|보내(?:집니다|져요))|\b(?:your (?:message|request|details|enquiry|inquiry)|it) (?:is|will be|gets) (?:sent|delivered|emailed)\b/i
const STILL_TO_SEND = /눌러야|누르셔야|보내야|직접 보내|해야 (?:전달|전송)|않|아니|\b(?:press|tap|click|hit) send\b|\bonce you send\b|\bnot\b|\bnothing\b/i

const KINDS = [
  { kind: 'use-limit', pattern: USE_LIMIT, detail: 'The owner gave no limit on how the details are used. Say what the box agrees to without "only": "I agree to being contacted about this message."' },
  { kind: 'notice', pattern: NOTICE, detail: 'This promises the visitor you will tell them something. The owner never said so: remove the sentence.' },
  { kind: 'delivery', pattern: DELIVERED, unless: STILL_TO_SEND, detail: 'The form opens the visitor\'s mail app; nothing is delivered until they press send there. Say that, or remove the sentence.' },
]

export function statementClaims(texts, { ownerText = '', accepted = [], posts = false } = {}) {
  const settled = new Set(accepted)
  const findings = []
  for (const sentence of texts.flatMap((text) => text.split(SPLIT)).map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    for (const { kind, pattern, unless, detail } of KINDS) {
      if (kind === 'delivery' && posts) continue
      const found = pattern.exec(sentence)
      if (!found || unless?.test(sentence) || pattern.test(ownerText) || settled.has(sentence) || findings.some((item) => item.context === sentence.slice(0, 80))) continue
      findings.push({ code: 'DESIGN_PROMISE_NOT_IN_BRIEF', text: found[0].trim(), context: sentence.slice(0, 80), detail })
    }
  }
  return findings
}
