import { textsOf } from './tree.mjs'

// A clinic page that talks about urgent symptoms must say where an emergency goes: a page that only says "call us" for something urgent
// can send a visitor to a phone line that does not give emergency care.
const URGENT = /응급|긴급|위급|급(?:하|할|한)\b|급하면|\bemergenc|\burgent|\bimmediate(?:ly)? (?:help|care|attention)/i
const ANIMAL = /동물|수의|펫|반려|\bvet(?:erinar\w*)?\b|\banimal|\bpets?\b/i
const ANIMAL_ROUTE = /동물\s*응급|24\s*시\s*(?:동물|응급)|animal (?:emergency|hospital)|emergency (?:vet|veterinar\w*)|\bER\b|nearest (?:emergency|animal)/i
const ROUTE = /\b(?:119|112|911|999|000)\b|응급실|응급\s*의료|emergency (?:room|department|services|number)|\bE\.?R\.?\b|nearest hospital|가까운 병원/i

export function emergencyIssues(tree, trade) {
  if (trade !== 'care') return []
  const text = textsOf(tree).map((entry) => entry.text).join(' ')
  const animal = ANIMAL.test(text)
  return URGENT.test(text) && !(animal ? ANIMAL_ROUTE.test(text) || ROUTE.test(text) : ROUTE.test(text)) ? [{ code: 'DESIGN_CARE_NO_EMERGENCY_NOTE',
    detail: animal ? 'The page speaks of urgent symptoms but never says where an emergency goes. Add one line: for an emergency go to the nearest animal emergency hospital (동물 응급실 / emergency vet), because this clinic is not an emergency service.' : 'The page speaks of urgent symptoms but never says where an emergency goes. Add one line: for an emergency call the local emergency number or go to the nearest emergency room, because this clinic is not an emergency service.' }] : []
}
