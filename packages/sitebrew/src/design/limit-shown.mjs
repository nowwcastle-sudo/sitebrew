import { PROCEDURE, RISK, corpusOf, tokensOf } from './claims.mjs'
import { occurrences } from './limits.mjs'
import { textsOf } from './tree.mjs'

const SENTENCE = /(?<=[.!?。])\s+|\n/

export function ownerLimits(brief) {
  const text = corpusOf(brief).join('\n')
  return [...new Set(text.split(SENTENCE).map((part) => part.trim()).filter((part) => part.length >= 8 && part.length <= 200 &&
    RISK.some((word) => part.toLowerCase().includes(word) && occurrences(part, word).every(Boolean))))]
}

export function limitsNotShown(brief, trees) {
  const pageTokens = trees.flatMap((tree) => textsOf(tree).flatMap(({ text }) => text.split(SENTENCE))).map((sentence) => new Set(tokensOf(sentence)))
  return ownerLimits(brief).filter((limit) => {
    const wanted = tokensOf(limit)
    return wanted.length && !pageTokens.some((have) => wanted.filter((token) => have.has(token)).length / wanted.length >= 0.6)
  })
}
