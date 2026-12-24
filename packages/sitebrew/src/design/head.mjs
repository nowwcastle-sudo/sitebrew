import { designRuntime } from './runtime.mjs'

// Page-level pieces a design page needs besides its tree: shared by the Studio preview and the compiled site,
// so both ship the same reset, CSS, fonts and the one script. Nothing here comes from the agent unchecked.
// Sitebrew's floor under every agent-written page. Zero-specificity where possible so the design can still override it,
// except the parts that are about people, not looks: a visible focus ring, no motion for people who turn it off, no sideways scroll.
export const DESIGN_RESET_CSS = [
  '*,*::before,*::after{box-sizing:border-box}html,body{margin:0}',
  '.sbd-root{min-height:100vh;overflow-x:clip}',
  ':where(.sbd-root){font-size:1rem;-webkit-text-size-adjust:100%}',
  ':where(.sbd-root img,.sbd-root video){max-width:100%;height:auto}:where(.sbd-root svg){max-width:100%}',
  ':lang(ko) .sbd-root{word-break:keep-all;overflow-wrap:break-word}',
  '.sbd-root :focus-visible{outline:3px solid currentColor;outline-offset:3px}',
  '@media (prefers-reduced-motion:reduce){.sbd-root *,.sbd-root *::before,.sbd-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}',
].join('\n')

export function designHead(design, { preview = false } = {}) {
  return { fonts: design.fonts, css: DESIGN_RESET_CSS + '\n' + design.css, script: designRuntime({ ...design.runtime, preview }) }
}
