#Requires -Version 5.1
<#
.SYNOPSIS
  Kira installer for Windows 10/11 (Docker Desktop or WSL2).
.DESCRIPTION
  Bootstraps Kira on Windows via Docker Compose (recommended, 3-container Zero-Trust stack)
  or falls back to WSL2 Ubuntu/Debian native installation.
  Usage:
    irm https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.ps1 | iex
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoUrl = if ($env:KIRA_REPO) { $env:KIRA_REPO } else { "https://github.com/AlexeyMihaylovDev/kira-agent.git" }
$InstallDir = if ($env:KIRA_DIR) { $env:KIRA_DIR } else { Join-Path $env:USERPROFILE "kira-agent" }

Write-Host ""
Write-Host "  KIRA — Personal AI Assistant Installer (Windows)" -ForegroundColor Green
Write-Host "  ------------------------------------------------" -ForegroundColor DarkGray
Write-Host ""

function Test-Command([string]$Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function New-RandomHex([int]$Bytes) {
  $buf = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buf) } finally { $rng.Dispose() }
  return ([System.BitConverter]::ToString($buf) -replace "-", "").ToLowerInvariant()
}

function Ensure-EnvKey([string]$Path, [string]$Key, [string]$Value) {
  $lines = @(Get-Content -Path $Path -Encoding UTF8)
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^(?:#\s*)?$([Regex]::Escape($Key))=(.*)$") {
      $existing = $Matches[1].Trim()
      if ([string]::IsNullOrWhiteSpace($existing)) {
        $lines[$i] = "$Key=$Value"
      }
      $found = $true
      break
    }
  }
  if (-not $found) {
    $lines += "$Key=$Value"
  }
  Set-Content -Path $Path -Value $lines -Encoding UTF8
}

$HasDocker = $false
if (Test-Command "docker") {
  try {
    $null = & docker compose version 2>$null
    if ($LASTEXITCODE -eq 0) { $HasDocker = $true }
  } catch {}
}

$HasWsl = Test-Command "wsl"

if (-not $HasDocker -and -not $HasWsl) {
  Write-Host "Neither Docker Desktop nor WSL2 was found on this machine." -ForegroundColor Yellow
  Write-Host ""
  Write-Host "Option 1 (Recommended): Install Docker Desktop for Windows:" -ForegroundColor Cyan
  Write-Host "  winget install -e --id Docker.DockerDesktop"
  Write-Host ""
  Write-Host "Option 2: Install WSL2 (Ubuntu) and run the Linux installer inside it:" -ForegroundColor Cyan
  Write-Host "  wsl --install"
  Write-Host ""
  Write-Host "After installing either one, re-run this command." -ForegroundColor White
  exit 1
}

if ($HasDocker) {
  Write-Host "[1/4] Docker Compose detected." -ForegroundColor Green

  if (-not (Test-Command "git")) {
    Write-Host "Git is required to clone the repository. Install it with:" -ForegroundColor Yellow
    Write-Host "  winget install -e --id Git.Git"
    exit 1
  }

  if (Test-Path (Join-Path $InstallDir ".git")) {
    Write-Host "[2/4] Updating existing repository in $InstallDir ..." -ForegroundColor Cyan
    & git -C $InstallDir pull --ff-only
  } else {
    Write-Host "[2/4] Cloning Kira into $InstallDir ..." -ForegroundColor Cyan
    & git clone $RepoUrl $InstallDir
  }

  $EnvFile = Join-Path $InstallDir ".env"
  $EnvExample = Join-Path $InstallDir ".env.example"
  if (-not (Test-Path $EnvFile)) {
    Copy-Item $EnvExample $EnvFile
    Write-Host "[3/4] Created $EnvFile from .env.example." -ForegroundColor Green
  } else {
    Write-Host "[3/4] Keeping existing $EnvFile." -ForegroundColor Green
  }

  # Auto-generate internal security tokens if empty so docker compose boots cleanly out-of-the-box.
  Ensure-EnvKey -Path $EnvFile -Key "POLICY_AGENT_TOKEN" -Value (New-RandomHex 32)
  Ensure-EnvKey -Path $EnvFile -Key "POLICY_ADMIN_TOKEN" -Value (New-RandomHex 32)
  Ensure-EnvKey -Path $EnvFile -Key "TELEGRAM_WEBHOOK_SECRET_TOKEN" -Value (New-RandomHex 24)
  Ensure-EnvKey -Path $EnvFile -Key "ASSISTANT_BEARER" -Value (New-RandomHex 32)
  Write-Host "      Ensured POLICY_AGENT_TOKEN, POLICY_ADMIN_TOKEN, TELEGRAM_WEBHOOK_SECRET_TOKEN, ASSISTANT_BEARER." -ForegroundColor DarkGray

  Write-Host ""
  Write-Host "Next steps:" -ForegroundColor Cyan
  Write-Host "  1. Open $EnvFile and set:"
  Write-Host "     - TELEGRAM_BOT_TOKEN (from @BotFather)"
  Write-Host "     - TELEGRAM_ALLOWED_USER_IDS (your Telegram user ID from @userinfobot)"
  Write-Host "     - MODEL_PROVIDER and its API key (or Claude/ChatGPT subscription)"
  Write-Host "  2. Start Kira in Docker:"
  Write-Host "     cd `"$InstallDir`""
  Write-Host "     docker compose up -d --build"
  Write-Host ""
  Write-Host "  (Optional) If using a Claude subscription without an API key:" -ForegroundColor DarkGray
  Write-Host "     docker compose exec kira-core claude auth login"
  Write-Host ""

  $StartNow = Read-Host "Build and start the Docker stack right now? [y/N]"
  if ($StartNow -match "^[yY]") {
    Write-Host "[4/4] Starting Kira 3-container stack via Docker Compose..." -ForegroundColor Cyan
    Push-Location $InstallDir
    try {
      & docker compose up -d --build
    } finally {
      Pop-Location
    }
    Write-Host "Kira stack is up! Check logs with: docker compose -f `"$InstallDir\docker-compose.yml`" logs -f" -ForegroundColor Green
  } else {
    Write-Host "[4/4] Ready! Edit $EnvFile and run 'docker compose up -d --build' inside $InstallDir." -ForegroundColor Green
  }
  exit 0
}

Write-Host "Docker Compose not detected — falling back to WSL2 Linux installer..." -ForegroundColor Yellow
& wsl bash -c "curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.sh | bash"
