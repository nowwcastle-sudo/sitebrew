// These browser-safe functions also run in the generated project.
function formPayload(payload) {
  const email = typeof payload?.email === 'string' ? payload.email.trim() : ''
  const message = typeof payload?.message === 'string' ? payload.message.trim() : ''
  const website = typeof payload?.website === 'string' ? payload.website.trim() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !message || message.length > 5000) return null
  return { email, message, website }
}

export async function submitStaticForm(formConfig, payload, { fetchFn = fetch } = {}) {
  const { provider, endpoint, accessKey } = formConfig
  const fields = formPayload(payload)
  if (!fields) return { ok: false, code: 'FORM_INVALID' }
  if (!endpoint || !['cf-worker', 'formspree', 'web3forms', 'launch-addon'].includes(provider)) {
    return { ok: false, code: 'FORM_UNCONFIGURED' }
  }
  const headers = { Accept: 'application/json' }
  let body
  if (provider === 'formspree' || provider === 'web3forms') {
    body = new FormData()
    body.set('email', fields.email)
    body.set('message', fields.message)
    if (provider === 'formspree') body.set('_gotcha', fields.website)
    else {
      if (fields.website) body.set('botcheck', fields.website)
      if (accessKey) body.set('access_key', accessKey)
    }
  } else {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(fields)
  }
  try {
    const response = await fetchFn(endpoint, { method: 'POST', body, headers, signal: AbortSignal.timeout(15000) })
    const result = await response.json().catch(() => null)
    return response.ok && result?.success !== false && result?.ok !== false
      ? { ok: true } : { ok: false, code: 'FORM_DELIVERY_FAILED' }
  } catch {
    return { ok: false, code: 'FORM_DELIVERY_FAILED' }
  }
}

const component = `'use client'

import { useState } from 'react'
import type { FormEvent } from 'react'
import { submitStaticForm } from './submit-form.mjs'

type State = 'idle' | 'pending' | 'success' | 'error'
export type SubmitConfig = {
  provider: string; endpoint: string | null; accessKey?: string
  emailLabel: string; messageLabel: string; submitLabel: string
  status: { pending: string; success: string; error: string }
}

export default function ContactForm({ config, attributes }: {
  config: SubmitConfig
  attributes: Record<string, string | boolean>
}) {
  const [state, setState] = useState<State>('idle')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state === 'pending' || !config.endpoint) return
    const form = event.currentTarget
    const data = new FormData(form)
    setState('pending')
    const result = await submitStaticForm(config, Object.fromEntries(data))
    if (result.ok) form.reset()
    setState(result.ok ? 'success' : 'error')
  }
  return <form {...attributes} onSubmit={submit}>
    <label>{config.emailLabel}<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
    <label>{config.messageLabel}<textarea name="message" required maxLength={5000} /></label>
    <div hidden><input name="website" tabIndex={-1} autoComplete="off" aria-label="Leave this blank" /></div>
    <button type="submit" disabled={!config.endpoint || state === 'pending'}>{config.submitLabel}</button>
    <output data-state={state} role="status" aria-live="polite">{state === 'idle' ? '' : config.status[state]}</output>
  </form>
}
`

const worker = `
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin')
    const allowed = env.CONTACT_FORM_ORIGIN
    const headers = {
      'Access-Control-Allow-Origin': allowed || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json',
    }
    const reply = (status, success) => new Response(JSON.stringify({ success }), { status, headers })
    if (allowed && origin && origin !== allowed) return reply(403, false)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return reply(405, false)
    let fields
    try {
      if (!request.body) return reply(400, false)
      const decoder = new TextDecoder('utf-8', { fatal: true })
      let text = '', bytes = 0
      for await (const chunk of request.body) {
        bytes += chunk.byteLength
        if (bytes > 32768) return reply(413, false)
        text += decoder.decode(chunk, { stream: true })
      }
      fields = formPayload(JSON.parse(text + decoder.decode()))
    } catch {
      return reply(400, false)
    }
    if (!fields) return reply(400, false)
    if (fields.website) return reply(200, true)
    if (!env.CONTACT_FORM_FORWARD_URL?.startsWith('https://')) return reply(503, false)
    try {
      const response = await fetch(env.CONTACT_FORM_FORWARD_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        redirect: 'error', body: JSON.stringify({ email: fields.email, message: fields.message }),
        signal: AbortSignal.timeout(10000),
      })
      await response.body?.cancel()
      return response.ok ? reply(200, true) : reply(502, false)
    } catch {
      return reply(502, false)
    }
  },
}
`

export function formFiles(documents) {
  if (!documents.some(({ submitForm }) => submitForm)) return {}
  return {
    'components/sitebrew/ContactForm.tsx': component,
    'components/sitebrew/submit-form.mjs': formPayload.toString() + '\nexport ' + submitStaticForm.toString() + '\n',
    ...(documents.some(({ submitForm }) => submitForm?.provider === 'cf-worker')
      ? { 'workers/contact-form.js': formPayload.toString() + '\n' + worker } : {}),
  }
}
