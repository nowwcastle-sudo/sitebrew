# Deriving Three Distinct Concepts From Owner Facts

Read `design-skills.md` first if external frontend skills may be active. Complete steps 1–6 before writing any HTML.

## Pre-HTML Concept Protocol

1. **Ask Once (`<= 5` questions)**: Request only high-leverage missing facts in plain owner language (first customer worry, hours, public prices, contact path, explicit limits); proceed with honest gaps if unanswered.
2. **Optional `dryRun` Seeds**: Run `sitebrew_compose_candidates` (`dryRun: true`, `brief`, `contentCore: {}`); inspect `bindable`, `openingIdeas` (`sectionOrders`), `craftKit`, and `qaLessonsWarning`.
3. **Three Visitor Moments**: Define 3 distinct real moments a customer opens the site (varying urgency, device, and new vs returning intent; `>= 1` mobile moment) and what builds trust in the first 5 seconds.
4. **One Fact-Backed Promise Per Moment**: Anchor each moment to a distinct verified owner fact in the owner's vocabulary. Drop any concept whose promise relies on an invented claim.
5. **Three Material Worlds Across 5 Surfaces**: Carry each business world across (a) first screen + `>= 10vw` focal display, (b) headings/dividers, (c) list drawings, (d) object-shaped contact form, (e) inner routes + 375px phone layout.
6. **Lock Route Parity & `concept.txt`**: Fix one shared route list across `a`, `b`, `c` (`/` + owner-justified subpages) and write one sentence (`moment + promise + world`) in `design/<id>/concept.txt`.

## Anti-Attractor Bounds (RLHF Slop -> Counter-Structure)

| NEVER Default (RLHF Slop) | Counter-Structure |
|---|---|
| Recoloring one skeleton across `a`, `b`, `c` | Vary layout skeleton plus `>= 2` of typography, color logic, illustration method, and density |
| Naming concepts by mood, trend, or price tier ("Modern", "Premium") | Name each concept by visitor moment, factual promise, and physical world |
| Trade cliché palettes (navy/forest for law/tax, teal for care, cream+terracotta) | Derive `<= 3` colors (+ ink/paper) from physical artifacts of this specific business |
| Hero-only skin ending above a generic stacked-box form | Shape `<form data-sb-form="contact">` on `/` as an artifact of the concept's world |
| Generic AI tells (all-caps eyebrows, `·` chains, `->` on every link, soft-shadow 3-card grids, gradient washes, monospace micro-labels) | Asymmetric bands, varied section rhythms, `60–75ch` reading measure, bespoke object SVGs |
| Hiding owner limits or inventing advice/credentials | Feature owner limits verbatim as trust architecture; never invent definitions, fees, or guarantees |

## Four Falsification Tests (Must Pass Before HTML)

| Test | Pass Criterion | Failure Action |
|---|---|---|
| **Swap Test** | Substituting a competitor's name and facts breaks the concept | Rebuild around an owner-specific fact or constraint |
| **Squint Test** | Blurred thumbnails of `a`, `b`, `c` show distinct block skeletons | Redesign layout topology and section sequence |
| **Fact Test** | Every headline, form option, and promise traces to `brief` | Delete untraceable figures/promises or isolate low-risk copy as proposal |
| **Default Test** | At most 1 candidate resembles standard trade conventions | Push safe drafts into distinct material worlds |

## Pre-Handover Layout Invariants (`1440px` & `375px`)

- ❌ Negative-offset badges, stamps, or oversized words overlapping prose -> ✅ Allocate dedicated grid/flow tracks so taller text pushes layout cleanly.
- ❌ Form `<select>`/`<input>` options offering hours or services outside `brief` -> ✅ Constrain form choices strictly to stated hours and offerings.
- ❌ Clipped mobile words, unpadded fixed bottom bars, or heavy SVGs -> ✅ Use `clamp()` display type, pad bottom above fixed bars, and keep SVGs compact.
