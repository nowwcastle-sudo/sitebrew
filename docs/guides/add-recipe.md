# 새 레시피 한 벌 더하기 · Add one recipe

한국어가 먼저이고, 영어는 아래 [English](#english)에 있다.

이 문서는 사람 또는 에이전트가 새 레시피 1벌(`registry/factory/recipes/<id>/DESIGN.md`)을 추가하고 `packages/sitebrew/assets/`에 반영하는 순서를 정한다.

## 먼저 알아 둘 것

- 레시피 원천은 `registry/factory/recipes/<id>/DESIGN.md` 한 파일이다. 머리(YAML front matter)가 값을 정하고, 본문은 분위기·쓰는 법·금기·기법을 적는다.
- 생성물(`packages/sitebrew/assets/recipes/<id>/`, `packages/sitebrew/assets/design-catalog.json`, `packages/sitebrew/assets/manifest.json`)은 손으로 고치지 않는다. 원천을 고친 뒤 `npm run sync:assets`로 재생성한다.
- 기존 레시피와 구분되는 정체성을 유지하기 위해 세 가지를 지킨다.
  1. **축·색·서체 차이**: 기존 레시피와 축 7개 중 2개 이상 다르게 두고, 팔레트나 서체 조합도 겹치지 않게 고른다.
  2. **서체 고유성**: 첫 화면 제목 서체(`fonts.display`)와 한글 제목체(`fonts.displayKo`)는 기존 레시피의 A·B 얼굴과 겹치지 않게 고른다.
  3. **히어로 등록**: `hero` (및 선택 사항 `alternates.hero`) 값은 `registry/factory/recipes/heroes.json`에 등록되어 있어야 `npm run sync:assets`가 통과한다.
- 아래 예시는 `r17-signpost`(안내판) 레시피와 `offset-card-stack` 히어로이다. 실제 추가 시에는 id·이름·값을 고쳐 쓴다.

## 1단계. 번호와 이름을 정한다

폴더 이름이 곧 `id`이다. 꼴은 `r<번호>-<이름>`이고, 번호는 기존 가장 큰 번호보다 하나 크게 쓴다. 소문자·숫자·가운데 줄(`-`)만 쓴다.

```sh
ls registry/factory/recipes
```

PowerShell에서는 `Get-ChildItem registry/factory/recipes`를 쓴다.

## 2단계. 축 7개를 고른다

축 7개는 `radius`(반경), `button`, `input`, `surface`, `table`, `header`, `shadow`이다. 허용 값과 궁합 규칙은 `registry/factory/styles/compat.json`에 있다.

- 기존 레시피와 2개 이상 다르게 고른다. 기존 값은 아래 명령으로 본다.
- `compat.json`의 계열(`families`) 규칙을 지킨다. 각진 `zero` 계열(`R0`·`B1`·`I3`·`C2`·`T4`·`H3`·`S2`·`C6`·`C8`)은 `mid`/`large` 계열 값과 섞지 않는다. `header: H4`는 `dashboard` 원형 전용이다.

```sh
grep -h "^id:\|^axes:" registry/factory/recipes/*/DESIGN.md
```

PowerShell: `Select-String -Path registry/factory/recipes/*/DESIGN.md -Pattern '^(id|axes):' | % { $_.Line }`

선택 축 `display`(`D1`~`D3`)와 `texture`(`X0`~`X8`)는 적지 않아도 된다.

## 3단계. 서체를 고른다

- `fonts.display`(라틴 제목체)와 `fonts.displayKo`(한글 제목체)는 기존 레시피의 A·B 얼굴과 겹치지 않게 고른다. 현재 사용 중인 서체는 아래 명령으로 본다.
- `fonts.body`는 기존 레시피와 같아도 되지만 한글을 지원하는 서체여야 한다.
- 서체 메타데이터는 `references/fonts/fonts.json` 및 `packages/sitebrew/scripts/design-catalog.mjs`(`koreanFontCdn`·`googleFamilies`)에 정의되어 있어야 한다.

```sh
grep -rhoE "item: font-[a-z0-9-]+" registry/factory/recipes | sort -u
```

## 4단계. 색과 모션을 정한다

- 색 논리 `colorLogic`(`K1`~`K9`)과 모션 `motion`(`M0`~`M3`)을 고른다. 이 예시는 `K1`·`M1`이다.
- `color.light`와 `color.dark`는 키가 같아야 하고, 값은 모두 `oklch(...)`로 쓴다. `background`·`foreground`·`card`·`popover`(각 `-foreground` 짝)·`primary`·`secondary`·`muted`·`accent`(각 `-foreground` 짝)·`muted-foreground`·`destructive`·`border`·`input`·`ring`과 상태색 `success`·`warning`·`info`(각 `-foreground` 짝)를 둔다.
- `npm run sync:assets` 실행 시 `design-catalog.mjs`가 `foreground`/`background` 및 `primary-foreground`/`primary` 대비(>= 4.5)를 검사한다. 본문 텍스트는 7:1 이상을 목표로 잡는다.
- 따뜻한 바탕색(색상각 60~95°)은 채도 `C`를 `0.012` 이하로 둔다.

## 5단계. 히어로 장면을 등록한다

히어로 `id`는 구성을 말하는 소문자·숫자·가운데 줄 이름으로 짓고, `registry/factory/recipes/heroes.json`에 설명을 추가한다. `alternates.hero`를 함께 추가하는 경우에도 해당 히어로가 `heroes.json`에 있어야 한다.

```json
  "offset-card-stack": {
    "label": "어긋나게 쌓인 카드 3장 + 왼쪽 정렬 제목"
  }
```

## 6단계. 레시피 파일을 쓴다

`registry/factory/recipes/<id>/DESIGN.md`를 만든다. 머리 칸의 뜻은 다음과 같다.

| 칸 | 뜻 |
|---|---|
| `id` · `name` · `mood` | 폴더 이름과 같은 `id` · 한글 이름 · 분위기 낱말 배열 |
| `axes` | 2단계의 축 7개 |
| `motion` · `colorLogic` · `dynamics` | 모션 · 색 논리 · 역동 기법 배열 |
| `signature` · `hero` | 대표 장면 배열 · 5단계의 히어로 `id` |
| `icons` · `fonts` · `color` | 아이콘 · 3단계의 서체 · 4단계의 색(`light`, `dark`) |
| `defaultTheme` | 선택(`light` 또는 `dark`, 기본값 `light`) |
| `archetypes` | 맞는 원형 1개 이상 |

본문에는 `## 분위기` · `## 쓰는 법` · `## 하지 말 것` · `## 레퍼런스에서 가져온 기법` 절을 둔다.

```yaml
---
id: r17-signpost
name: 안내판
mood: [안내, 따뜻, 또렷]
axes: { radius: R1, button: B2, input: I1, surface: C1, table: T1, header: H5, shadow: S3 }
motion: M1
colorLogic: K1
dynamics: [clip-reveal]
signature: [hero, ledger]
hero: offset-card-stack
icons: { library: lucide, weight: G1 }
fonts:
  display: { family: "Londrina Solid", item: font-londrina-solid, weight: 400, tuned: "첫 화면·섹션 제목 전용. 굵기 400, 행간 0.95" }
  displayKo: { family: "Jua", item: font-jua }
  body: { family: "Noto Sans KR", item: font-noto-sans-kr, tuned: "본문 16px/1.7 굵기 400·700" }
color:
  light:
    background: "oklch(0.9500 0.0120 85.00)"
    foreground: "oklch(0.2200 0.0300 60.00)"
    card: "oklch(0.9800 0.0100 85.00)"
    card-foreground: "oklch(0.2200 0.0300 60.00)"
    popover: "oklch(0.9800 0.0100 85.00)"
    popover-foreground: "oklch(0.2200 0.0300 60.00)"
    primary: "oklch(0.4000 0.0900 200.00)"
    primary-foreground: "oklch(0.9800 0.0100 200.00)"
    secondary: "oklch(0.9200 0.0250 85.00)"
    secondary-foreground: "oklch(0.2200 0.0300 60.00)"
    muted: "oklch(0.9200 0.0250 85.00)"
    muted-foreground: "oklch(0.4200 0.0300 60.00)"
    accent: "oklch(0.9000 0.0500 70.00)"
    accent-foreground: "oklch(0.3000 0.0800 60.00)"
    border: "oklch(0.6000 0.0300 70.00)"
    input: "oklch(0.5200 0.0300 70.00)"
    ring: "oklch(0.4000 0.0900 200.00)"
    destructive: "oklch(0.5 0.19 27)"
    success: "oklch(0.5 0.1 155)"
    success-foreground: "oklch(0.985 0.005 155)"
    warning: "oklch(0.55 0.12 60)"
    warning-foreground: "oklch(0.985 0.005 60)"
    info: "oklch(0.47 0.15 255)"
    info-foreground: "oklch(0.985 0.004 255)"
  dark:
    background: "oklch(0.2000 0.0200 60.00)"
    foreground: "oklch(0.9400 0.0150 85.00)"
    card: "oklch(0.2400 0.0220 60.00)"
    card-foreground: "oklch(0.9400 0.0150 85.00)"
    popover: "oklch(0.2400 0.0220 60.00)"
    popover-foreground: "oklch(0.9400 0.0150 85.00)"
    primary: "oklch(0.7800 0.0900 200.00)"
    primary-foreground: "oklch(0.1800 0.0300 200.00)"
    secondary: "oklch(0.2800 0.0250 60.00)"
    secondary-foreground: "oklch(0.9400 0.0150 85.00)"
    muted: "oklch(0.2800 0.0250 60.00)"
    muted-foreground: "oklch(0.7400 0.0250 80.00)"
    accent: "oklch(0.3400 0.0500 70.00)"
    accent-foreground: "oklch(0.9400 0.0300 80.00)"
    border: "oklch(0.5200 0.0300 70.00)"
    input: "oklch(0.6000 0.0300 70.00)"
    ring: "oklch(0.7800 0.0900 200.00)"
    destructive: "oklch(0.7 0.16 25)"
    success: "oklch(0.74 0.11 155)"
    success-foreground: "oklch(0.19 0.02 155)"
    warning: "oklch(0.8 0.12 75)"
    warning-foreground: "oklch(0.2 0.03 75)"
    info: "oklch(0.74 0.12 255)"
    info-foreground: "oklch(0.19 0.014 255)"
archetypes: [local, landing]
---

## 분위기

따뜻한 모래색 바탕에 짙은 청록 주색 하나를 쓰는 안내판 같은 화면이다. 글자는 먹갈색이고, 강조는 주색 한 점이다.

## 쓰는 법

- 맞는 원형은 동네 가게·시설 안내(`local`)와 한 가지를 알리는 한 쪽짜리 소개(`landing`)이다.
- 첫 화면은 히어로 `offset-card-stack` 이다: 왼쪽 정렬 제목 아래에 카드 세 장이 조금씩 어긋나게 쌓인다.
- 모션은 M1 이다. 카드는 위에서 걷는 clip-reveal 로 등장하고, 동작 줄이기에서는 완성된 채 보인다.

## 하지 말 것

- 주색을 두 가지로 늘리지 않는다. 버튼·링크·강조는 청록 하나다.
- 카드 그림자를 겹쳐 쌓아 깊이를 만들지 않는다. 어긋남으로만 깊이를 준다.

## 레퍼런스에서 가져온 기법

- 안내판 : 큰 제목 한 줄과 짧은 설명 한 줄, 그 아래 카드가 한 묶음이다.
```

B 얼굴(`alternates`)은 선택이다. 쓰려면 `registry/factory/recipes/r1-measure/DESIGN.md`의 `alternates` 칸을 참고한다.

## 7단계. 카탈로그·자산 동기화 및 검증

1. `packages/sitebrew/scripts/design-catalog.mjs`의 `recipeLabels`에 새 레시피 `id`의 영문 레이블을 추가한다.
2. 필요하면 `references/palettes/recipe-derived.json`·`references/fonts/pairs.json`에 대응하는 팔레트/서체 쌍을 추가한다.
3. 아래 명령으로 번들 자산을 동기화·검증하고 테스트를 실행한다. 모두 종료 코드 0이어야 한다.

```sh
npm run sync:assets
npm run check:assets
npm test
```

생성·갱신된 `packages/sitebrew/assets/` 파일과 원천 파일을 함께 커밋한다.

---

## English

This guide shows how a person or an agent adds one recipe (`registry/factory/recipes/<id>/DESIGN.md`) and syncs it into `packages/sitebrew/assets/`.

### What to know first

- A recipe has one source file: `registry/factory/recipes/<id>/DESIGN.md`. The YAML front matter sets the values, and the body documents mood, usage, constraints, and techniques.
- Do not edit bundled artifacts under `packages/sitebrew/assets/` by hand. Edit the sources and run `npm run sync:assets`.
- Keep each new recipe distinct:
  1. **Axes, palette, and typefaces**: differ in at least 2 of the 7 axes from every existing recipe, and choose a distinct palette and display typeface pairing.
  2. **Display typeface uniqueness**: avoid repeating `fonts.display` and `fonts.displayKo` across existing A and B recipe faces.
  3. **Registered hero**: `hero` (and `alternates.hero` if present) must exist in `registry/factory/recipes/heroes.json` for `npm run sync:assets` to succeed.

### Steps

1. **Name.** Folder name = `id` = `r<next number>-<name>` (`ls registry/factory/recipes`). Use lowercase letters, digits, and hyphens only.
2. **Axes.** Pick the 7 axes (`radius`, `button`, `input`, `surface`, `table`, `header`, `shadow`; allowed values and compatibility rules are in `registry/factory/styles/compat.json`). Do not mix the angular `zero` family (`R0`, `B1`, `I3`, `C2`, `T4`, `H3`, `S2`, `C6`, `C8`) with `mid` or `large` values. `H4` is for the `dashboard` archetype only.
3. **Typefaces.** Choose unused `display` and `displayKo` faces whose family metadata is defined in `references/fonts/fonts.json` and `packages/sitebrew/scripts/design-catalog.mjs`. `body` may repeat, but must support Korean when targeting Korean sites.
4. **Colour and motion.** Choose `colorLogic` and `motion`. Give `color.light` and `color.dark` the same keys in `oklch(...)`. `design-catalog.mjs` checks minimum `4.5:1` contrast for `foreground`/`background` and `primary-foreground`/`primary` (aim for `7:1` for body copy). Warm backgrounds (hue 60–95°) should keep chroma `<= 0.012`.
5. **Hero entry.** Register the hero ID and label in `registry/factory/recipes/heroes.json`.
6. **Recipe file.** Write `registry/factory/recipes/<id>/DESIGN.md` with the required front-matter fields (`id`, `name`, `mood`, `axes`, `motion`, `colorLogic`, `dynamics`, `signature`, `hero`, `icons`, `fonts`, `color`, `archetypes`) and the four body sections (`## 분위기`, `## 쓰는 법`, `## 하지 말 것`, `## 레퍼런스에서 가져온 기법`).
7. **Sync and verify.** Add the English label to `recipeLabels` in `packages/sitebrew/scripts/design-catalog.mjs` (and any matching entries in `references/palettes/recipe-derived.json` / `references/fonts/pairs.json`), then run:

```sh
npm run sync:assets
npm run check:assets
npm test
```

Commit both the source files and the synced `packages/sitebrew/assets/` files together.
