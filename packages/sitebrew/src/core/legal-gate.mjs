// What a Korean site must have or avoid before it is published, read from the law text on 2026-12-24.
// Single responsibility: turn a resolved site view into blockers. No file or network access.
//
// 개인정보 보호법 제30조 제1항: whoever processes personal data must set and publish a privacy policy.
//   A site that only shows a phone number or a mailto link processes none. A working form does (email, message).
// 의료법 제56조 제2항: medical advertising (any medium, a clinic's own website included) must not carry patient
//   experience stories (2호), comparison with other providers (4호), operation scenes (6호), exaggeration or false
//   claims (3호, 8호). 제57조 pre-review applies to listed media only; a clinic's own website is not among them
//   (시행령 제24조), so the rules apply without a review step.
const MEDICAL_WORDS = /치과|의원|병원|한의원|클리닉|의료|진료|dental|dentist|clinic|hospital|medical/i
const MEDICAL_PRESETS = new Set(['clinic', 'medical'])
const PRIVACY_PAGE = /privacy|개인정보/i

const MEDICAL_PATTERNS = [
  { law: '의료법 제56조 제2항 제2호', pattern: /치료\s*(?:경험담|후기)|환자\s*후기|시술\s*후기|before\s*(?:\/|&|and)?\s*after|비포\s*애프터|전후\s*사진/i },
  { law: '의료법 제56조 제2항 제6호', pattern: /수술\s*장면|시술\s*장면/ },
  { law: '의료법 제56조 제2항 제4호', pattern: /타\s*(?:병원|치과|의원)|다른\s*(?:병원|치과|의원)|보다\s*(?:저렴|낫)/ },
  { law: '의료법 제56조 제2항 제3호·제8호', pattern: /최고|최상|최초|유일|국내\s*1\s*위|1\s*위|100\s*%|완치|부작용\s*(?:없|제로)|무통|통증\s*없|확실한\s*효과|효과\s*보장/ },
]
const EXPERIENCE_COMPONENT = /testimonial|quote|review|social-proof/i

function textsOf(value, out = []) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value) textsOf(item, out)
  else if (value && typeof value === 'object') for (const item of Object.values(value)) textsOf(item, out)
  return out
}

export function isMedicalSite(ir, view) {
  if (MEDICAL_PRESETS.has(String(ir.archetypePreset).toLowerCase())) return true
  return MEDICAL_WORDS.test([view.brand?.name, ...view.pages.map(({ title }) => title)].filter(Boolean).join(' '))
}

export function legalRequirements(ir, view, { locale = ir.locale } = {}) {
  const blockers = []
  const korean = String(locale ?? 'ko').toLowerCase().startsWith('ko')
  const collects = view.forms?.submitForm?.enabled === true
  const hasPrivacy = view.pages.some((page) => page.legal === true && (PRIVACY_PAGE.test(page.route) || PRIVACY_PAGE.test(page.title ?? '')))
  if (collects && !hasPrivacy) {
    blockers.push({ code: 'TRUTH_PRIVACY_POLICY_MISSING', law: korean ? '개인정보 보호법 제30조' : 'Privacy policy before collecting form data (Korea: 개인정보 보호법 제30조)',
      reason: 'The contact form collects email addresses and messages, so a privacy policy page is required before publishing.',
      fix: 'Add a page with legal: true and a /privacy route (L1 patch addPages + addSections) that states purpose, retention, destruction, rights and the contact for data questions. The owner or a lawyer writes the text; Sitebrew does not draft it.' })
  }
  if (korean && isMedicalSite(ir, view)) {
    for (const section of Object.values(view.sections)) {
      if (EXPERIENCE_COMPONENT.test(section.componentId)) {
        blockers.push({ code: 'TRUTH_MEDICAL_AD_RISK', sectionId: section.id, law: '의료법 제56조 제2항 제2호',
          reason: 'Patient testimonials and treatment stories are banned in medical advertising. Remove this section.' })
        continue
      }
      for (const text of textsOf(section.props)) {
        const hit = MEDICAL_PATTERNS.map(({ law, pattern }) => ({ law, match: pattern.exec(text)?.[0] })).find(({ match }) => match)
        if (hit) {
          blockers.push({ code: 'TRUTH_MEDICAL_AD_RISK', sectionId: section.id, law: hit.law, match: hit.match,
            reason: `"${hit.match}" is a banned or exaggerating medical ad claim. Reword it with plain, checkable facts.` })
          break
        }
      }
    }
  }
  return { blockers }
}
