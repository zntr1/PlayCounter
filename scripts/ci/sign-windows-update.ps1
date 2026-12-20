# Windows CI signs the finished installer here so the updater key stays out of the build.
param([switch]$VerifyAuthenticode)

$ErrorActionPreference = "Stop"
$bundle = Join-Path $env:GITHUB_WORKSPACE "apps\desktop\src-tauri\target\release\bundle\nsis"
$installers = @(Get-ChildItem -LiteralPath $bundle -Filter "*-setup.exe" -File)
if ($installers.Count -ne 1) {
  throw "Expected exactly one NSIS installer, found $($installers.Count)."
}

$installer = $installers[0].FullName
corepack pnpm --filter @playcounter/desktop exec tauri signer sign $installer
if ($LASTEXITCODE -ne 0) {
  throw "Failed to sign the Windows update."
}

if ($VerifyAuthenticode) {
  & "$PSScriptRoot\verify-windows-signatures.ps1" -Installer $installer
}
