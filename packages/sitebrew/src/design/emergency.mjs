import { textsOf } from './tree.mjs'

// A clinic page that talks about urgent symptoms must say where an emergency goes: a page that only says "call us" for something urgent
// can send a visitor to a phone line that does not give emergency care.
const URGENT = /응급|긴급|위급|급(?:하|할|한)\b|급하면|\bemergenc|\burgent|\bimmediate(?:ly)? (?:help|care|attention)/i
const ROUTE = /\b(?:119|112|911|999|000)\b|응급실|응급\s*의료|emergency (?:room|department|services|number)|\bE\.?R\.?\b|nearest hospital|가까운 병원/i

export function emergencyIssues(tree, trade) {
  if (trade !== 'care') return []
  const text = textsOf(tree).map((entry) => entry.text).join(' ')
  return URGENT.test(text) && !ROUTE.test(text) ? [{ code: 'DESIGN_CARE_NO_EMERGENCY_NOTE',
    detail: 'The page speaks of urgent symptoms but never says where an emergency goes. Add one line: for an emergency call the local emergency number (119, 911, 112) or go to the nearest emergency room, because this clinic is not an emergency service.' }] : []
}
