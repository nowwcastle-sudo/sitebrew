import { generateBrandSvg } from './brand-svg.mjs'

// Original geometric artwork dedicated to the public domain (CC0 1.0).
export const CC0_PACK = Object.freeze({
  'cc0-studio-calm': generateBrandSvg({ motif: 'brand-wave', brand: { colors: { primary: '#38576b', secondary: '#dde8e9' } } }),
  'cc0-clinic-care': generateBrandSvg({ motif: 'hero-motif', brand: { colors: { primary: '#388075', secondary: '#dceee7' } } }),
  'cc0-product-grid': generateBrandSvg({ motif: 'editorial-grid', brand: { colors: { primary: '#8d5640', secondary: '#efd8c9' } } }),
})
