# Sitebrew one-line installer for Windows PowerShell 5.1 and PowerShell 7.
#   $env:SITEBREW_COMMIT = '<published 40-hex SHA>'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/<published 40-hex SHA>/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
# This file is plain ASCII with NO byte order mark, on purpose. install.ps1 starts with a BOM so that Windows PowerShell 5.1 reads its Korean
# text when you run it as a file. A string downloaded with irm keeps that BOM as its first character (U+FEFF); then `param(...)` is no longer
# the first statement and `irm install.ps1 | iex` stops with a parse error. So this bootstrap downloads install.ps1 of the pinned commit, removes
# the BOM and runs it in this same window (no new process, no execution-policy change, the window stays open).
# Preview only (nothing is installed): set $env:SITEBREW_WHATIF = '1' first.
# SITEBREW_COMMIT is required. install.ps1 is read from that immutable commit, checked against the digest recorded in this bootstrap, and gets
# -Commit so the repository is acquired and checked by the same immutable identity before any plugin or doctor code runs.
# The result is in $LASTEXITCODE: 0 ok, 1 a download or clone failed, 2 a wrong option or folder, 3 something is missing or needs your answer, 4 refused to start.
# The Korean lines are spelled as hexadecimal code points so this file stays ASCII (T converts them).
# SITEBREW_RAW_BASE (tests only): replaces https://raw.githubusercontent.com, and is accepted only when it points to http://127.0.0.1 or http://localhost.
& {
  $ErrorActionPreference = 'Stop'
  function T([string]$hex) { return (-join ($hex -split ' ' | ForEach-Object { [char][Convert]::ToInt32($_, 16) })) }
  $owner = 'nowwcastle-sudo'
  $tag = 'v0.2.10'
  $installerSha256 = 'e9c048771bf6e0d03df352a3ed4fd41090221f87a3bb3616fed4c8596646d4d3'
  if ($owner -eq ('__' + 'OWNER__')) {
    Write-Host (T 'C774 20 C124 CE58 20 C548 B0B4 B294 20 C544 C9C1 20 AC8C C2DC 20 C804 20 D310 C785 B2C8 B2E4 20 2D 20 AC8C C2DC B41C 20 C800 C7A5 C18C C758 20 C548 B0B4 B97C 20 C4F0 C138 C694 2E')
    Write-Host '  This install line is a version from before publication - use the instructions in the published repository.' -ForegroundColor DarkGray
    $global:LASTEXITCODE = 4
    return
  }
  if (-not $env:SITEBREW_COMMIT) {
    Write-Host (T 'AC8C C2DC B41C C774 20 C815 D655 D55C 20 C124 CE58 20 D30C C77C C744 20 C904 C5B4 20 C2E4 D589 D558 C9C0 20 C54A C544 C694 2E')
    Write-Host '  The published commit is required. Copy the complete PowerShell install line from the published README.' -ForegroundColor DarkGray
    $global:LASTEXITCODE = 4
    return
  }
  $commit = $env:SITEBREW_COMMIT.Trim().ToLower()
  if ($commit -notmatch '^[0-9a-f]{40}$') {
    Write-Host ((T '53 49 54 45 42 52 45 57 5F 43 4F 4D 4D 49 54 20 C740 20 34 30 C790 B9AC 20 31 36 C9C4 C218 20 CEE4 BC0B 20 53 48 41 20 C608 C694 2E 20 BC1B C740 20 AC12 3A') + " $commit")
    Write-Host "  SITEBREW_COMMIT must be a full 40-character hexadecimal commit SHA (got: $commit)." -ForegroundColor DarkGray
    $global:LASTEXITCODE = 2
    return
  }
  $base = 'https://raw.githubusercontent.com'
  if ($env:SITEBREW_RAW_BASE -match '^http://(127\.0\.0\.1|localhost):[0-9]+/?$') { $base = $env:SITEBREW_RAW_BASE.TrimEnd('/') }
  $url = "$base/$owner/sitebrew/$commit/install.ps1"
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
  try {
    $client = New-Object System.Net.WebClient
    try { [byte[]]$bytes = $client.DownloadData($url) } finally { $client.Dispose() }
  } catch {
    Write-Host ((T 'C124 CE58 20 D30C C77C C744 20 BC1B C9C0 20 BABB D588 C2B5 B2C8 B2E4 2E 20 C778 D130 B137 20 C5F0 ACB0 ACFC 20 C8FC C18C B97C 20 D655 C778 D558 C138 C694 3A') + " $url")
    Write-Host "  Could not download the installer. Check your internet connection and the address: $url" -ForegroundColor DarkGray
    $global:LASTEXITCODE = 1
    return
  }
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $actualSha256 = ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLower() } finally { $sha.Dispose() }
  if ($actualSha256 -ne $installerSha256) {
    Write-Host (T 'C124 CE58 20 D30C C77C C744 C758 20 C548 D574 D504 AC00 20 AC8C C2DC B41C C758 20 C548 D574 D504 C640 C640 20 B2E4 B985 B2C8 B2E4 2E')
    Write-Host "  The downloaded installer digest does not match this release. Nothing was executed. Expected $installerSha256; got $actualSha256." -ForegroundColor DarkGray
    $global:LASTEXITCODE = 4
    return
  }
  $text = [Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xFEFF)
  $opts = @{}
  if ($env:SITEBREW_WHATIF -eq '1') { $opts['WhatIf'] = $true }
  $opts['Commit'] = $commit
  & ([scriptblock]::Create($text)) @opts
}
