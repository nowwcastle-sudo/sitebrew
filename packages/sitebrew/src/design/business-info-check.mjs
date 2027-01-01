import { businessPlan } from '../core/channels.mjs'

const PLACED = /data-sb-piece\s*=\s*["']business-info["']/

export function businessInfoIssues(view) {
  const plan = businessPlan(view.verifiedFacts, view.brand?.name)
  if (!plan.sellsOnline) return []
  const issues = []
  if (plan.missing.length) {
    issues.push({ code: 'DESIGN_BUSINESS_INFO_INCOMPLETE', missing: plan.missing,
      note: 'The owner said this site sells online. Ask the owner for the missing items and add them as verifiedFacts (representative, business-number, mail-order-number, hosting; address, phone, email as usual). Do not invent any.' })
  }
  const pages = Object.entries(view.design?.pages ?? {})
  if (pages.length && !pages.some(([route, html]) => route === '/' && PLACED.test(html))) {
    issues.push({ code: 'DESIGN_BUSINESS_INFO_NOT_SHOWN', note: 'Place <div data-sb-piece="business-info"> (or a footer) on the home page: the law asks for it on the first screen of the shop.' })
  }
  return issues
}
