
export const BEFORE_PAINT_THEME_SCRIPT = `try {
  const k = 'sb-theme';
  const t = localStorage.getItem(k);
  if (t === 'light' || t === 'dark') document.documentElement.dataset.sbTheme = t;
} catch {}`

export function bindThemeToggle(button) {
  if (!button) return
  const root = document.documentElement
  const preference = matchMedia('(prefers-color-scheme: dark)')
  const controller = new AbortController()
  const isDark = () => root.dataset.sbTheme ? root.dataset.sbTheme === 'dark' : preference.matches
  const update = () => button.setAttribute('aria-pressed', String(isDark()))
  const toggle = (event) => {
    if (event.defaultPrevented) return
    const theme = isDark() ? 'light' : 'dark'
    root.dataset.sbTheme = theme
    try { localStorage.setItem('sb-theme', theme) } catch {}
    update()
  }
  const onKey = (event) => {
    if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && /^[dD]$/.test(event.key) &&
        !event.target?.closest?.('input, textarea, select, [contenteditable]')) toggle(event)
  }
  update()
  const { signal } = controller
  button.addEventListener('click', toggle, { signal })
  document.addEventListener('keydown', onKey, { signal })
  preference.addEventListener('change', update, { signal })
  return () => controller.abort()
}

export const THEME_TOGGLE_RUNTIME_SCRIPT =
  '(' + bindThemeToggle.toString() + ")(document.querySelector('[data-sb-theme-toggle]'))"
