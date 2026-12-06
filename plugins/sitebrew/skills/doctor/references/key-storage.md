# Non-secret directory storage (Claude Code only)

Load this only when you explain the `HIGGSFIELD_DIR` plugin setting or when the doctor prints a `note env-bridge` line. It is part of the plugin build (copied with the skill).

- The plugin settings dialog accepts only `HIGGSFIELD_DIR`, a non-secret folder path. Provider credentials are not plugin options and the hook never copies them.
- At every session start the hook copies a non-empty `HIGGSFIELD_DIR` into that session's shell, so restart Claude Code after changing it.
- A variable the user already set wins over the option.
- A value that contains a single quote is not copied. The doctor prints a `note env-bridge` line.
- **PowerShell commands never receive a value that contains `/` or `\`** on Windows, so `HIGGSFIELD_DIR` reaches Bash commands only. The doctor prints a `note env-bridge` line for it. For PowerShell set the plain variable yourself: `setx HIGGSFIELD_DIR "<folder>"`, then restart Claude Code.
- PowerShell receives the copied directory only in Claude Code v2.1.296 or later. If it still shows `note HIGGSFIELD_DIR`, set the plain environment variable instead.
