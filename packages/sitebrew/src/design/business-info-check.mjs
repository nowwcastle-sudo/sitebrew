// A shop that takes orders or payments on its site is a "cyber mall" under the Electronic Commerce Act (art. 10(1), Enforcement Decree
// art. 11-4): it must show who runs it. This check is on only when the owner said the site sells online (fact sells-online = yes);
// a plain information site is not stopped, it only gets the facts reported.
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
