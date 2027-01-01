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

export function formEndpointProblem(submit) {
  if (!submit || typeof submit !== 'object' || submit.enabled !== true || typeof submit.endpoint !== 'string') return undefined
  let url
  try { url = new URL(submit.endpoint) } catch { return undefined }
  if (submit.provider === 'formspree') {
    if (url.hostname === 'formspree.io' && /^\/f\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return undefined
    return `A Formspree endpoint looks like https://formspree.io/f/abcdwxyz (the form's "Endpoint" in Formspree). ${url.hostname === 'formspree.io' ? 'This one is a Formspree page address, not the endpoint' : 'This one is not a formspree.io address'}, so every message would be lost without an error.`
  }
  if (submit.provider === 'web3forms') {
    if (url.hostname === 'api.web3forms.com' && url.pathname === '/submit') return undefined
    return 'A Web3Forms form posts to https://api.web3forms.com/submit with the access key in accessKey. This endpoint is something else, so every message would be lost without an error.'
  }
  return undefined
}

export const WEB3FORMS_ENDPOINT = 'https://api.web3forms.com/submit'
export function designFormTarget(submit) {
  if (!submit || submit.enabled !== true) return { endpoint: null, accessKey: null }
  const endpoint = submit.endpoint ?? (submit.provider === 'web3forms' && submit.accessKey ? WEB3FORMS_ENDPOINT : null)
  return { endpoint, accessKey: submit.provider === 'web3forms' && submit.accessKey ? submit.accessKey : null }
}
