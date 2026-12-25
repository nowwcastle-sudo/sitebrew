// Three deliberately different bakery concepts written as ordinary site files, the way an agent hands them over.
// Facts are typed as bindings only; no hour, price or promise is typed here.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const brief = {
  name: '하늘빵집', language: 'ko', purpose: '동네 빵집 소개와 방문 안내', audience: '근처에 사는 주민',
  tagline: '매일 아침 직접 굽는 빵',
  phone: '02-3141-5926', email: 'hello@haneulbread.kr', address: '서울특별시 마포구 월드컵로 12길 5',
  hours: '평일 07:00 – 19:00, 토요일 07:00 – 15:00, 일요일 휴무',
  menu: [{ name: '소금빵', price: '3,500원' }, { name: '단팥빵', price: '3,000원' }, { name: '우유식빵', price: '5,500원' }],
}

const m = (i) => `{{sections.menu.props.items.${i}.title}}`
const p = (i) => `{{sections.menu.props.items.${i}.meta}}`
const loaf = (fill, stroke) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" role="img" aria-label="갓 구운 빵 그림"><ellipse cx="100" cy="70" rx="80" ry="40" fill="${fill}" stroke="${stroke}" stroke-width="4"/><path d="M55 60 Q70 40 85 60 M95 55 Q110 35 125 55 M135 62 Q148 46 160 62" fill="none" stroke="${stroke}" stroke-width="4" stroke-linecap="round"/></svg>`

const files = {
  'a/concept.txt': '식탁 위의 아침: 따뜻한 크림색 바탕에 책처럼 읽히는 소개와 메뉴.',
  'a/loaf.svg': loaf('#e8b86d', '#8a4b1f'),
  'a/style.css': `
body{margin:0;background:#fbf4e6;color:#3a2412;font-family:'Noto Serif KR',serif;line-height:1.75}
header{display:flex;justify-content:space-between;align-items:center;padding:1.2rem 6vw;border-bottom:2px solid #3a2412}
header a{color:#3a2412;margin-left:1.5rem;text-decoration:none;font-weight:700}
.brand{font-size:1.5rem;font-weight:900}
.hero{display:grid;grid-template-columns:1.1fr .9fr;gap:3rem;align-items:center;padding:5rem 6vw}
.hero h1{font-size:clamp(2.4rem,5vw,4rem);line-height:1.2;margin:0 0 1rem}
.hero img{width:100%;height:auto}
.cta{display:inline-block;background:#8a4b1f;color:#fff;padding:.9rem 1.6rem;text-decoration:none;font-weight:700;min-height:44px}
.menu{background:#3a2412;color:#fbf4e6;padding:4rem 6vw}
.menu ul{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:1.5rem}
.menu li{border:2px solid #e8b86d;padding:1.4rem}
.menu strong{display:block;font-size:1.3rem}
.visit{padding:4rem 6vw;display:grid;gap:1rem}
.visit address{font-style:normal}
footer{padding:2rem 6vw;border-top:2px solid #3a2412}
@media (max-width:760px){.hero{grid-template-columns:1fr;padding:3rem 6vw}header{flex-direction:column;gap:.6rem}}
`,
  'a/index.html': `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>{{brand.name}}</title><link rel="stylesheet" href="style.css"></head><body>
<header><span class="brand">{{brand.name}}</span><nav aria-label="주 메뉴"><a href="/">처음</a><a href="/visit">오시는 길</a></nav></header>
<main><section class="hero"><div><h1>매일 아침, 갓 구운 빵이 식탁에 오릅니다</h1><p>{{brand.name}}은 동네 이웃을 위한 작은 빵집입니다.</p><a class="cta" href="tel:{{facts.phone}}">전화하기 {{facts.phone}}</a></div><img src="loaf.svg" alt="갓 구운 빵 그림"></section>
<section class="menu" aria-labelledby="menu-h"><h2 id="menu-h">오늘의 빵</h2><ul><li><strong>${m(0)}</strong>${p(0)}</li><li><strong>${m(1)}</strong>${p(1)}</li><li><strong>${m(2)}</strong>${p(2)}</li></ul></section>
<section class="visit"><h2>영업시간</h2><p data-sb-piece="open-now"></p><p>{{facts.hours}}</p></section></main>
<footer><address>{{facts.address}} · {{facts.phone}} · <a href="mailto:{{facts.email}}">{{facts.email}}</a></address></footer></body></html>`,
  'a/visit/index.html': `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>오시는 길 · {{brand.name}}</title><link rel="stylesheet" href="../style.css"></head><body>
<header><span class="brand">{{brand.name}}</span><nav aria-label="주 메뉴"><a href="/">처음</a><a href="/visit">오시는 길</a></nav></header>
<main class="visit"><h1>오시는 길</h1><address>{{facts.address}}</address><p>{{facts.hours}}</p><p>전화 {{facts.phone}}</p></main>
<footer><a href="mailto:{{facts.email}}">{{facts.email}}</a></footer></body></html>`,

  'b/concept.txt': '작업대의 새벽: 어두운 판 위에 큰 글자로 빵 이름을 쓴 포스터형 목록.',
  'b/style.css': `
body{margin:0;background:#16130f;color:#f3ece0;font-family:'Pretendard',sans-serif;line-height:1.6}
.top{position:sticky;top:0;background:#16130f;border-bottom:1px solid #4a4236;display:flex;gap:1.5rem;align-items:center;padding:1rem 5vw;z-index:2}
.top strong{margin-right:auto;letter-spacing:.08em}
.top a{color:#f3ece0;text-decoration:none;padding:.6rem 0;min-height:44px;display:inline-flex;align-items:center}
.poster{padding:6vw 5vw 3vw}
.poster h1{font-size:clamp(3rem,11vw,9rem);line-height:.95;margin:0;text-transform:none;letter-spacing:-.03em}
.poster p{max-width:34rem;color:#d8cdb9}
dl.board{margin:0;padding:0 5vw 4vw}
dl.board div{display:flex;justify-content:space-between;gap:1rem;border-top:1px solid #4a4236;padding:1.2rem 0;font-size:clamp(1.3rem,3vw,2.2rem)}
dl.board dd{margin:0;color:#ffb347}
.strip{background:#ffb347;color:#16130f;padding:2rem 5vw;display:flex;flex-wrap:wrap;gap:1rem 3rem}
.strip a{color:#16130f;font-weight:800}
@media (max-width:700px){.top{flex-wrap:wrap}}
`,
  'b/index.html': `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>{{brand.name}}</title><link rel="stylesheet" href="style.css"></head><body>
<div class="top"><strong>{{brand.name}}</strong><a href="/">메뉴판</a><a href="/visit">위치</a></div>
<main><section class="poster"><h1>오늘 구운 것</h1><p>{{brand.name}}의 진열대를 그대로 옮겼습니다.</p></section>
<dl class="board"><div><dt>${m(0)}</dt><dd>${p(0)}</dd></div><div><dt>${m(1)}</dt><dd>${p(1)}</dd></div><div><dt>${m(2)}</dt><dd>${p(2)}</dd></div></dl>
<section class="strip"><span>{{facts.address}}</span><span>{{facts.hours}}</span><a href="tel:{{facts.phone}}">{{facts.phone}}</a></section></main></body></html>`,
  'b/visit/index.html': `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>위치 · {{brand.name}}</title><link rel="stylesheet" href="../style.css"></head><body>
<div class="top"><strong>{{brand.name}}</strong><a href="/">메뉴판</a><a href="/visit">위치</a></div>
<main class="poster"><h1>위치</h1><p>{{facts.address}}</p><p>{{facts.hours}}</p><p><a href="mailto:{{facts.email}}" style="color:#ffb347">{{facts.email}}</a></p></main></body></html>`,

  'c/concept.txt': '동네 골목 지도: 연한 초록 바탕에 둥근 카드로 길 안내를 먼저 보여 준다.',
  'c/style.css': `
body{margin:0;background:#e9f3e4;color:#1f3a24;font-family:'Noto Sans KR',sans-serif;line-height:1.7}
.wrap{max-width:68rem;margin:0 auto;padding:0 5vw}
nav.bar{background:#1f3a24;color:#fff}
nav.bar .wrap{display:flex;gap:1.5rem;align-items:center;padding-top:.8rem;padding-bottom:.8rem}
nav.bar a{color:#fff;text-decoration:none;min-height:44px;display:inline-flex;align-items:center}
nav.bar .name{margin-right:auto;font-family:'Do Hyeon',sans-serif;font-size:1.5rem}
.way{padding:3rem 0}
.way h1{font-family:'Do Hyeon',sans-serif;font-size:clamp(2.2rem,6vw,3.6rem);margin:0 0 1rem}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1.2rem}
.card{background:#fff;border-radius:1.6rem;padding:1.4rem;box-shadow:0 6px 0 #b7d4ae}
.card h2{margin-top:0;font-size:1.2rem}
.pill{display:inline-block;background:#1f3a24;color:#fff;border-radius:99rem;padding:.4rem 1rem;margin:.2rem .2rem 0 0}
.tabs [role="tab"]{background:#fff;border:2px solid #1f3a24;border-radius:99rem;padding:.5rem 1rem;margin-right:.4rem;min-height:44px;cursor:pointer}
.tabs [role="tab"][aria-selected="true"]{background:#1f3a24;color:#fff}
`,
  'c/index.html': `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>{{brand.name}}</title><link rel="stylesheet" href="style.css"></head><body>
<nav class="bar" aria-label="주 메뉴"><div class="wrap"><span class="name">{{brand.name}}</span><a href="/">빵</a><a href="/visit">가는 길</a></div></nav>
<main class="wrap"><section class="way"><h1>골목 끝, 빵 냄새 나는 집</h1><p data-sb-piece="open-now"></p>
<div class="cards"><div class="card"><h2>주소</h2><p>{{facts.address}}</p></div><div class="card"><h2>영업시간</h2><p>{{facts.hours}}</p></div><div class="card"><h2>연락</h2><p><a href="tel:{{facts.phone}}">{{facts.phone}}</a></p></div></div>
<h2>진열대</h2><p><span class="pill">${m(0)} ${p(0)}</span><span class="pill">${m(1)} ${p(1)}</span><span class="pill">${m(2)} ${p(2)}</span></p></section></main></body></html>`,
  'c/visit/index.html': `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>가는 길 · {{brand.name}}</title><link rel="stylesheet" href="../style.css"></head><body>
<nav class="bar" aria-label="주 메뉴"><div class="wrap"><span class="name">{{brand.name}}</span><a href="/">빵</a><a href="/visit">가는 길</a></div></nav>
<main class="wrap"><section class="way"><h1>가는 길</h1><div class="card"><p>{{facts.address}}</p><p>{{facts.hours}}</p><p><a href="mailto:{{facts.email}}">{{facts.email}}</a></p></div></section></main></body></html>`,
}

export function writeDesigns(root, folder = 'design') {
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, folder, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}
