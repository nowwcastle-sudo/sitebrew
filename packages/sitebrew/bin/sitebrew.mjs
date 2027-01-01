#!/usr/bin/env node
import { agentView } from '../src/cli/agent-view.mjs'
import { callTool, failure } from '../src/cli/facade.mjs'
import { isRecord } from '../src/core/ir.mjs'
import { COMPILER_VERSION, ProjectRegistry, errorWithCode } from '../src/core/project.mjs'
import { readLocalInputFile } from '../src/core/safe-path.mjs'
import { DeploySession } from '../src/deploy/gate.mjs'
import { runMcpServer } from '../src/mcp/server.mjs'
import { closeAllBrowserPools } from '../src/qa/browser-pool.mjs'
import { StudioManager } from '../src/studio/server.mjs'

const HELP = [
  'Usage: sitebrew <mcp|preflight|new|revise|media-import|deliver|studio|deploy> [options]',
  '  --json                      Print the structured tool result.',
  '  --project <dir>             Local project directory (default: current directory).',
  '  --host 127.0.0.1            Studio loopback host (the default and only allowed value).',
  '  --input <jsonFile>          Read tool arguments from a JSON object.',
  '  --media <dir>               Optional local media directory.',
  '  --accept-default-candidate true  deliver: build candidate a when none was picked in Studio.',
  '  --browser <bool>            Inspect local browsers during preflight.',
  '  --require-server <bool>     Use the server Node minimum; --node is an alias.',
  '  --create <bool>             Create a missing project directory during preflight.',
  '  media-import --slot <id> --file <path> [--source <user-file|agent-gen>] [--alt <text>] [--expected-revision <n>]',
  '  deploy --target <name> [--visibility <scope>] prepares an approval.',
  '  deploy --approval-id <id> executes a Studio approval, or pass --target, --visibility and --artifact-hash after confirmation.',
  '  --help, --version           Print help or the package version.',
  'Input files (--input), one JSON object per command; the field names are the MCP tool arguments:',
  '  new      {"brief":{"name":"..."},"contentCore":{},"designFolder":"design","dryRun":true}   dryRun checks and saves nothing; leave it out to compose once.',
  '  revise   {"mode":"L1","expectedRevision":1,"payload":{"designFolder":"design"}}   or payload {"selectedCandidate":"a"}, {"verifiedFacts":{...}}.',
  '  Take projectId from the preflight answer; --project <dir> finds it for you. Fields of the brief: docs/guides/brief.md.',
].join('\n')

const BOOL_OPTIONS = {
  '--node': 'requireServer', '--require-server': 'requireServer',
  '--browser': 'checkBrowser', '--check-browser': 'checkBrowser', '--create': 'create',
  '--accept-default-candidate': 'acceptDefaultCandidate',
}
const VALUE_OPTIONS = {
  '--project': 'projectDir', '--media': 'mediaDir', '--input': 'input', '--mode': 'mode',
  '--expected-revision': 'expectedRevision', '--target-revision': 'targetRevision',
  '--output-mode': 'outputMode', '--target': 'target', '--approval-id': 'approvalId',
  '--host': 'host', '--visibility': 'visibility', '--artifact-hash': 'artifactHash', '--site-url': 'siteUrl',
  '--slot': 'slotId', '--file': 'filePath', '--source': 'source', '--alt': 'alt',
}

function invalid(message) {
  throw errorWithCode('INVALID_INPUT', message)
}

function parseOptions(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index]
    if (flag === '--json') continue
    const key = Object.hasOwn(BOOL_OPTIONS, flag) ? BOOL_OPTIONS[flag] :
      Object.hasOwn(VALUE_OPTIONS, flag) ? VALUE_OPTIONS[flag] : undefined
    if (!key || Object.hasOwn(options, key)) invalid('Unknown or duplicate option: ' + flag)
    const value = argv[++index]
    if (value === undefined || (!value && key !== 'alt') || value.startsWith('--')) invalid('Missing value for ' + flag)
    if (Object.hasOwn(BOOL_OPTIONS, flag)) {
      if (!['true', 'false'].includes(value)) invalid(flag + ' expects true or false.')
      options[key] = value === 'true'
    } else if (['expectedRevision', 'targetRevision'].includes(key)) {
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) invalid(flag + ' expects a positive integer.')
      options[key] = Number(value)
    } else options[key] = value
  }
  return options
}

function loadInput(path) {
  if (path === undefined) return {}
  let input
  try {
    const bytes = readLocalInputFile(path, { maxBytes: 8 * 1024 * 1024 })
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    invalid('Cannot read --input as a local UTF-8 JSON file.')
  }
  if (!isRecord(input)) invalid('--input must contain a JSON object.')
  return input
}

async function execute(command, { input, ...options }, registry, context) {
  const args = { ...loadInput(input), ...options }
  const projectDir = args.projectDir ?? process.cwd()
  if (command === 'preflight') return callTool('sitebrew_preflight', { ...args, projectDir }, registry)
  if (command === 'new') {
    const { brief = {}, contentCore = {}, deltas = {}, referenceDna, runBrowserSmoke, dryRun, designFolder,
      create = true, projectId: _projectId, ...preflight } = args
    const result = await callTool('sitebrew_preflight', { ...preflight, projectDir, create }, registry)
    if (!result.ok) return result
    return callTool('sitebrew_compose_candidates', {
      projectId: result.data.projectId, brief, contentCore, deltas,
      ...(referenceDna === undefined ? {} : { referenceDna }),
      ...(runBrowserSmoke === undefined ? {} : { runBrowserSmoke }),
      ...(dryRun === undefined ? {} : { dryRun }),
      ...(designFolder === undefined ? {} : { designFolder }),
    }, registry)
  }

  const { projectRoot, projectId } = registry.projectByDirectory(projectDir)
  if (args.projectId !== undefined && args.projectId !== projectId) {
    throw errorWithCode('UNKNOWN_PROJECT_ID', 'The supplied project ID does not match the project directory.')
  }
  const toolArgs = { ...args, projectId }
  delete toolArgs.projectDir
  switch (command) {
    case 'revise':
      return callTool('sitebrew_revise', { mode: 'L1', ...toolArgs }, registry)
    case 'media-import': {
      const { expectedRevision = registry.readProject(projectRoot).ir?.revision, projectId, ...payload } = toolArgs
      return callTool('sitebrew_revise', { projectId, expectedRevision, mode: 'media_import', payload }, registry, context)
    }
    case 'studio': {
      const { host = '127.0.0.1', ...studioArgs } = toolArgs
      if (host !== '127.0.0.1') invalid('Studio binds only to 127.0.0.1.')
      return callTool('sitebrew_studio_open', { mode: 'compare', ...studioArgs }, registry, context)
    }
    case 'deliver': {
      const { manifest } = registry.readProject(projectRoot)
      return callTool('sitebrew_compile', { outputMode: manifest.outputMode,
        expectedRevision: manifest.revision, ...toolArgs }, registry, context)
    }
    case 'deploy': {
      if (toolArgs.approvalId !== undefined) return callTool('sitebrew_deploy_execute', toolArgs, registry, context)
      const { manifest } = registry.readProject(projectRoot)
      return callTool('sitebrew_deploy_prepare', { expectedRevision: manifest.revision, ...toolArgs }, registry, context)
    }
    default: return failure('INVALID_INPUT', 'Unknown Sitebrew command.')
  }
}

const [command, ...argv] = process.argv.slice(2)
if (command === '--version' && argv.length === 0) {
  process.stdout.write(COMPILER_VERSION + '\n')
} else if (!command || command === '--help' || argv.includes('--help')) {
  process.stdout.write(HELP + '\n')
} else if (command === 'mcp' && argv.length === 0) {
  const onMcpSignal = async (signal) => {
    await closeAllBrowserPools()
    process.exit(signal === 'SIGINT' ? 130 : 143)
  }
  const onSigInt = () => { void onMcpSignal('SIGINT') }
  const onSigTerm = () => { void onMcpSignal('SIGTERM') }
  process.once('SIGINT', onSigInt)
  process.once('SIGTERM', onSigTerm)
  try {
    await runMcpServer()
  } catch (error) {
    if (process.env.SITEBREW_DEBUG === '1') process.stderr.write(String(error.stack ?? error) + '\n')
    process.exitCode = 1
  } finally {
    process.off('SIGINT', onSigInt)
    process.off('SIGTERM', onSigTerm)
    await closeAllBrowserPools()
  }
} else {
  const studioManager = new StudioManager()
  const deploySession = new DeploySession()
  let finish
  const interrupted = ['studio', 'deploy'].includes(command) ? new Promise((resolve) => { finish = resolve }) : undefined
  let shuttingDown = false
  const onSignal = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    if (finish) finish()
    await Promise.allSettled([closeAllBrowserPools(), studioManager.closeAll(), deploySession.closeAll()])
    if (['new', 'revise'].includes(command)) {
      process.exit(signal === 'SIGINT' ? 130 : 143)
    }
  }
  const onSigInt = () => { void onSignal('SIGINT') }
  const onSigTerm = () => { void onSignal('SIGTERM') }
  if (['studio', 'deploy', 'new', 'revise'].includes(command)) {
    process.once('SIGINT', onSigInt)
    process.once('SIGTERM', onSigTerm)
  }
  let result
  try {
    if (!['preflight', 'new', 'revise', 'media-import', 'deliver', 'studio', 'deploy'].includes(command)) invalid('Unknown Sitebrew command.')
    result = await execute(command, parseOptions(argv), new ProjectRegistry(), { studioManager, deploySession })
  } catch (error) {
    const code = ['INVALID_INPUT', 'UNKNOWN_PROJECT_ID', 'UNSAFE_PATH', 'PROJECT_STATE_INVALID', 'PROJECT_BUSY'].includes(error.code)
      ? error.code : 'OPERATION_FAILED'
    result = failure(code, code === 'OPERATION_FAILED' ? 'The project operation failed.' : error.message)
  }
  try {
    if (argv.includes('--json')) process.stdout.write(JSON.stringify(agentView(result)) + '\n')
    else if (command === 'studio' && result.ok) {
      process.stdout.write('Open Sitebrew Studio: ' + result.data.launchUrl + '\n')
    } else if (command === 'deploy' && result.ok) {
      const { approvalId, target, visibility, artifactHash, status, url, files } = result.data
      const detail = status ? (url ?? files?.join(', ') ?? status) : [approvalId, target, visibility, artifactHash].join(' ')
      process.stdout.write(result.summary + '\n' + detail + '\n')
    } else {
      const blockers = result.blockers.map(({ code }) => code).join(', ')
      process.stdout.write(result.summary + (blockers ? ' [' + blockers + ']' : '') + '\n')
    }
    process.exitCode = result.ok ? 0 : 1
    if (result.ok && command === 'studio') await interrupted
    if (result.ok && result.data?.status === 'temporary' && command === 'deploy') {
      await Promise.race([interrupted, deploySession.wait()])
    }
  } finally {
    process.off('SIGINT', onSigInt)
    process.off('SIGTERM', onSigTerm)
    await Promise.allSettled([closeAllBrowserPools(), studioManager.closeAll(), deploySession.closeAll()])
  }
}
