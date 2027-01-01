import { designRuntime } from './runtime.mjs'

export const DESIGN_RESET_CSS = [
  '*,*::before,*::after{box-sizing:border-box}html,body{margin:0}',
  '.sbd-root{min-height:100vh;overflow-x:clip}',
  ':where(.sbd-root){font-size:1rem;-webkit-text-size-adjust:100%}',
  ':where(.sbd-root img,.sbd-root video){max-width:100%;height:auto}:where(.sbd-root svg){max-width:100%}',
  ':lang(ko) .sbd-root{word-break:keep-all;overflow-wrap:break-word}',
  ':where(.sbd-root input:not([type=checkbox]):not([type=radio]),.sbd-root select,.sbd-root textarea){max-width:100%;min-width:0}',
  ':where(.sbd-root [data-sb-order-config] li){display:flex;flex-wrap:wrap;align-items:center;gap:.4em .8em;justify-content:space-between}',
  ':where(.sbd-root [data-sb-order-config] output){min-width:1.6em;text-align:center}',
  '.sbd-root :focus-visible{outline:3px solid currentColor;outline-offset:3px}',
  '@media (prefers-reduced-motion:reduce){.sbd-root *,.sbd-root *::before,.sbd-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}',
].join('\n')

export function designHead(design, { preview = false } = {}) {
  return { fonts: design.fonts, css: DESIGN_RESET_CSS + '\n' + design.css, script: designRuntime({ ...design.runtime, preview }) }
}
