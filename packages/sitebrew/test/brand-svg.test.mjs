import assert from 'node:assert/strict'
import test from 'node:test'
import { generateBrandSvg } from '../src/media/brand-svg.mjs'

test('generateBrandSvg renders supported motifs and falls back to hero-motif', () => {
  const tokens = {
    mode: 'dark',
    dark: { primary: '#112233', secondary: 'rgb(10, 20, 30)', surface: 'oklch(0.95 0.02 240)' },
    light: { primary: '#abcdef', secondary: '#fedcba', surface: '#ffffff' },
  }

  const hero = generateBrandSvg({ motif: 'hero-motif', tokens })
  assert.ok(hero.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img">'))
  assert.ok(hero.includes('<rect width="640" height="360" fill="oklch(0.95 0.02 240)"/>'))
  assert.ok(hero.includes('<circle cx="130" cy="300" r="175" fill="rgb(10, 20, 30)"/>'))
  assert.ok(hero.includes('<g fill="#112233" color="#112233"><circle cx="340" cy="135" r="105"/>'))

  const grid = generateBrandSvg({ motif: 'editorial-grid', tokens })
  assert.ok(grid.includes('<path d="M90 68h192v224H90zm212 0h244v100H302zm0 120h244v104H302z" opacity=".76"/>'))

  const wave = generateBrandSvg({ motif: 'brand-wave', tokens })
  assert.ok(wave.includes('<path d="M0 235Q155 390 325 194T640 115v245H0Z"/>'))
  assert.ok(wave.includes('stroke="currentColor" stroke-width="2"/>'))

  const unknown = generateBrandSvg({ motif: 'unknown-motif', tokens })
  assert.equal(unknown, hero)
})

test('generateBrandSvg sanitizes unsafe colors and XML-escapes label in <title>', () => {
  const svg = generateBrandSvg({
    brand: {
      colors: {
        primary: 'red" onclick="alert(1)',
        secondary: 'javascript:alert(1)',
        surface: 'url(https://evil.test/x)',
      },
    },
    label: 'Solbit & "Co" <Workshop>\'\x00',
  })

  assert.ok(svg.includes('<title>Solbit &amp; &quot;Co&quot; &lt;Workshop&gt;&apos;</title>'))
  assert.ok(svg.includes('<rect width="640" height="360" fill="#f3f7fa"/>'))
  assert.ok(svg.includes('<circle cx="130" cy="300" r="175" fill="#d4e2ef"/>'))
  assert.ok(svg.includes('<g fill="#245c8a" color="#245c8a">'))
  assert.equal(svg.includes('onclick'), false)
  assert.equal(svg.includes('javascript:'), false)
})
