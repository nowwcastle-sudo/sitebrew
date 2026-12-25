// How many concepts the design step makes and how many it keeps for the owner: the one place this is set.
// More concepts than are kept means the extra ones are made by parallel designers and the weakest are dropped before the owner sees
// anything (plugins/sitebrew/skills/new/references/candidates.md). It costs about twice the design tokens, so only the models that gain
// from it use it. The server cannot see which model drives it: the agent reads its own model name and picks its row.
export const DESIGN_PLAN = {
  default: { concepts: 3, keep: 3 },
  models: { sonnet: { concepts: 6, keep: 3 } },
}

// SITEBREW_DESIGN_CONCEPTS=<3..8> forces one number for every model (3 turns the extra concepts off); anything else is ignored.
export function designPlan(env = process.env) {
  const forced = Number(env.SITEBREW_DESIGN_CONCEPTS)
  const valid = Number.isInteger(forced) && forced >= DESIGN_PLAN.default.keep && forced <= 8
  const models = valid ? {} : DESIGN_PLAN.models
  const base = valid ? { concepts: forced, keep: DESIGN_PLAN.default.keep } : DESIGN_PLAN.default
  const rule = Object.entries(models).map(([name, row]) => `a ${name[0].toUpperCase() + name.slice(1)} model makes ${row.concepts} and keeps ${row.keep}`).join('; ')
  const more = base.concepts > base.keep || Object.keys(models).length
  return { ...base, models,
    instruction: base.concepts > base.keep
      ? `Make ${base.concepts} concepts and keep ${base.keep}: read references/candidates.md now and follow it instead of steps 3 and 4. Without parallel subagents make ${base.keep} as the skill says.`
      : more ? `Make ${base.concepts} concepts as the skill says, except: ${rule}, when it can run subagents in parallel. Then read references/candidates.md now and follow it instead of steps 3 and 4. Any other model, or no parallel subagents: ${base.concepts}.`
        : `Make ${base.concepts} concepts as the skill says.` }
}
