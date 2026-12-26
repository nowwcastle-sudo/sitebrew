# Installing Sitebrew — instructions for AI agents

You are an AI coding agent (Claude Code, Codex or similar) and a person asked you to install Sitebrew for them. Follow the steps in order. The full-kit commands use PowerShell on Windows. Run the plugin commands in Claude Code or in the terminal as shown.

Sitebrew version: `v2.0.1` · core MCP runtime: `sitebrew@2.0.1` · full-kit installer: `create-sitebrew@2.0.1` · repository: `https://github.com/nowwcastle-sudo/sitebrew`

## Rules for you

- **Ask the person before you install any program** (Node, Git, Claude Code, Codex, Chrome). Show the exact command first.
- **Ask the person which agent to set up**: `claude`, `codex` or `both`. Do not pick for them.
- **Offer the plugin-only installation first.** It needs only Node `>=22.12.0` and no clone. Install the full kit only when the person asks for it, or when they need Launch Add-on server output. If Node is older than `24.13.0`, the full-kit installer stops, so do not start it; say so and offer the plugin-only installation.
- **Never ask for, read or print an API key or token.** Sitebrew works without keys. Keys are added later by the person with `/plugin configure sitebrew@sitebrew`, not in chat.
- **Do not run anything as administrator.** The installer refuses to start in an administrator window.
- **Pin the version.** Use `create-sitebrew@2.0.1` for the full kit. The published package records the immutable commit for that release. Use the pinned release in the marketplace commands below for the plugin installation.
- When a step fails twice for the same reason, stop and tell the person the command, the exit code and the last 20 lines of output.

## Step 1 — Check the operating system

Sitebrew's MCP runtime supports Windows, macOS, and Linux. On macOS or Linux, run `uname -s` and check for `Darwin` or `Linux`. On Windows, run `[System.Environment]::OSVersion.VersionString` in PowerShell and check for `Microsoft Windows NT 10.0` (Windows 10 and 11 both report 10.0).

Use the plugin-only steps on any of these systems. For the full repository kit on Windows, also follow Steps 3–5.

## Step 2 — Check the tools

First ask the person which agent to set up: `claude`, `codex` or `both`. Then run the relevant lines below. Check Git for the full kit. Check only the agent or agents the person chose.

```powershell
node -v
npm -v
git --version
claude --version
codex --version
```

| Tool | Works when | Windows install command (ask first) |
|---|---|---|
| Node | `>=22.12.0` for the core runtime. `>=24.13.0` for the full kit and Launch Add-on server output | `winget install --id OpenJS.NodeJS.LTS -e` |
| npm | `npx` is available. The full kit requires npm `>=11.6.2` | comes with Node |
| Git (full kit) | any version prints | `winget install --id Git.Git -e` |
| Claude Code | prints a version (only if the person chose `claude` or `both`) | `winget install --id Anthropic.ClaudeCode -e` |
| Codex | prints a version (only if the person chose `codex` or `both`) | `winget install --id OpenAI.Codex -e` |

- A command that is "not recognized" means the tool is missing.
- After you install a missing tool, open a new terminal and repeat its version check.
- Claude Code and Codex need the person to sign in once with their own account. Ask them to do it; do not do it for them.

### Plugin-only installation

In Claude Code:

```text
/plugin marketplace add nowwcastle-sudo/sitebrew#v2.0.1
/plugin install sitebrew@sitebrew
```

For Codex, run in the terminal:

```sh
codex plugin marketplace add nowwcastle-sudo/sitebrew --ref v2.0.1
codex plugin add sitebrew@sitebrew
```

Continue at Step 6. The plugin uses npm once per pinned release to prepare `sitebrew@2.0.1` in the user's `~/.cache/sitebrew/mcp-v1/` directory. Node runs MCP directly from that version. No repository clone or global MCP registration is needed. Disable the plugin in the host to stop launching it.

## Steps 3 to 5 — full kit only

Steps 3, 4 and 5 install the full repository kit and use PowerShell commands on Windows. Skip them for the plugin-only installation and go to Step 6.

## Step 3 — Choose the folder

Use `$HOME\sitebrew` unless the person asks for another place. Run the installer **from the home folder**, not from inside a copy of the `create-sitebrew` package (npm then looks for the command in the wrong place).

```powershell
Set-Location $HOME
Test-Path "$HOME\sitebrew"
```

- **Works:** `False` (the folder does not exist yet), or the folder exists and is empty.
- **Otherwise:** ask the person for another folder name. Never delete or empty a folder yourself.
- Folders under `C:\Windows` or `C:\Program Files` are refused by the installer.

## Step 4 — Preview the install

Replace `<tool>` with the person's answer (`claude`, `codex` or `both`). This changes nothing.

```powershell
npx --yes create-sitebrew@2.0.1 sitebrew --dry-run --tool <tool>
```

- **Works:** exit code `0` and lines that start with `[dry-run] would run:`. The Git plan initializes an empty repository, fetches a 40-character commit, and checks it out detached.
- Lines that start with `[dry-run] would ask:` are the installer's own questions (for example, whether to save the folder in `SITEBREW_DIR`). In Step 5, `--yes` answers them with yes.
- Show the planned lines to the person and ask: "Install now?" Continue only on a clear yes.

## Step 5 — Install

```powershell
npx --yes create-sitebrew@2.0.1 sitebrew --yes --tool <tool>
"exit=$LASTEXITCODE"
```

`--yes` answers yes to the installer's own questions. It fetches Sitebrew's published commit into `sitebrew`, saves that folder in the user environment variable `SITEBREW_DIR`, and installs the plugin. Tell the person this before you run it.

| Exit code | Meaning | What you do |
|---|---|---|
| 0 | Done | Go to Step 6 |
| 1 | A download, clone or plugin command failed | Check the internet connection, then run the same command once more |
| 2 | A wrong option or folder | Go back to Step 3 and choose another folder |
| 3 | Something is missing, or a new terminal is needed | Read the last lines: install what they name (ask first), open a new PowerShell, run again |
| 4 | The installer refused to start | It is an unpublished or administrator copy: use a normal PowerShell and the exact command above |

The one-line PowerShell installer (`get.ps1`) uses the same exit codes.

## Step 6 — Check the result

Restart the chosen agent so it loads the plugin. In that agent, call the `sitebrew_preflight` MCP tool with an existing site or empty project directory as `projectDir`. Set `create: false` when checking an existing directory.

- **Works:** the tool reports `ok: true`. A reminder about an optional browser or provider is fine for a local preview.
- If the tool reports a blocker, show its message and ask before installing anything it requires. If the tool is unavailable, check the plugin installation and that `node` and `npx` are on the agent's PATH.

If the person chose `claude` or `both`, also run:

```powershell
claude plugin list
```

- **Works:** the list contains `sitebrew@sitebrew`.

### If your agent cannot run the MCP tools or slash commands

Use the same runtime from a normal shell. Run these in an empty folder. They need Node `>=22.12.0` and no clone.

```sh
npx -y sitebrew@2.0.1 --help
npx -y sitebrew@2.0.1 preflight --json
```

`--help` lists every subcommand (`preflight`, `new`, `revise`, `media-import`, `deliver`, `studio`, `deploy`). `preflight --json` prints the same check as the `sitebrew_preflight` tool. Tell the person that `new` needs a brief, and that Studio and the plugin skills give the better path.

## Step 7 — Tell the person what to do next

Tell them, in their language:

1. Which agent passed MCP preflight and which path holds the full kit, if installed.
2. Open the agent in an **empty folder** for the new site and run `/sitebrew:new`. In Codex, ask for the sitebrew new skill.
3. Use `/sitebrew:revise` to make changes and `/sitebrew:deliver` to compile and deploy. In Codex, ask for those skills by name.
4. Optional keys (real photos, legal checks, preview links) are added with `/plugin configure sitebrew@sitebrew`. Never paste a key into the chat.

Then show them the last lines of the installer output.

## Other ways to install

If `npx` cannot be used, the same install is available as:

```powershell
npm create sitebrew@2.0.1 sitebrew -- --yes --tool <tool>
```

```powershell
$env:SITEBREW_COMMIT = '91085a3347ea05e5144e1ab898bfdb00863f1b5d'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/91085a3347ea05e5144e1ab898bfdb00863f1b5d/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
```

The second one asks its questions in the terminal, so it suits a person typing, not an agent. More about Sitebrew is in [README.md](README.md).
