// launch-factory 위치 해석기 — 한 곳에서만 경로를 정한다.
//   외부 코드를 실행할 수 있는 폴더이므로 운영자가 지정한 --lf 인자 또는 LF_DIR 만 쓴다.
//   이름을 댄 후보에 features/outcomes.generated.json 이 없으면 다른 자리로 넘어가지 않고 null.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const TABLE_FILE = join('features', 'outcomes.generated.json')

export function resolveLf({ arg, env = process.env }) {
  const candidate = arg !== undefined ? arg : env.LF_DIR
  if (typeof candidate !== 'string' || !candidate.trim()) return null
  const dir = resolve(candidate)
  return existsSync(join(dir, TABLE_FILE)) ? dir : null
}
