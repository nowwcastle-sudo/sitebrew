// What a visitor can actually do on the finished site, said plainly. Used by compose and compile results.
export const FORM_PROVIDERS = ['formspree', 'web3forms', 'cf-worker', 'launch-addon']
export const HOW_TO_CONNECT_FORM =
  'Create a form endpoint (Formspree https://formspree.io, Web3Forms https://web3forms.com, or your own Cloudflare Worker), ' +
  'then save forms.submitForm { provider, enabled: true, endpoint } with sitebrew_revise mode L1 payload { patch: { forms: { ... } } }, ' +
  'or give formProvider and formEndpoint in the brief. The form collects an email and a message. ' +
  'A site that collects email addresses needs a privacy policy page (which law applies depends on where your visitors live, for example GDPR in the EU, CCPA in California, PIPA in Korea), or publishing is blocked.'

export function formStatus(forms = {}) {
  const submit = forms.submitForm
  if (submit?.enabled === true) return { mode: 'submit', connected: true, provider: submit.provider }
  if (forms.contactLink) {
    return { mode: 'link', connected: false,
      message: 'There is no signup or contact form. Visitors can only use the email or phone link, so nothing is collected on the site. ' + HOW_TO_CONNECT_FORM }
  }
  return { mode: 'none', connected: false, message: 'The site has no form and no contact link. Add a contact fact (email or phone) or connect a form. ' + HOW_TO_CONNECT_FORM }
}
