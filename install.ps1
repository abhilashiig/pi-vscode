# One-line Windows PowerShell installer for pi-vscode (Pi Coding Agent for VS Code)
# Usage: irm https://raw.githubusercontent.com/abhilashiig/pi-vscode/main/install.ps1 | iex

$ErrorActionPreference = "Stop"

$Repo = "abhilashiig/pi-vscode"
$RepoUrl = "https://github.com/$Repo.git"
$Ref = if ($env:PI_VSCODE_REF) { $env:PI_VSCODE_REF } else { "main" }

function Find-EditorCli {
  if ($env:PI_VSCODE_CLI) { return $env:PI_VSCODE_CLI }
  foreach ($candidate in @("code", "code-insiders", "cursor", "codium")) {
    if (Get-Command $candidate -ErrorAction SilentlyContinue) {
      return $candidate
    }
  }
  throw "VS Code CLI ('code') not found in PATH. Install VS Code CLI or set `$env:PI_VSCODE_CLI."
}

$CliBin = Find-EditorCli
$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("pi-vscode-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir | Out-Null

try {
  $VsixPath = $null

  try {
    Write-Host "[pi-vscode] Checking latest GitHub Release for $Repo..."
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "pi-vscode-installer" }
    $asset = $release.assets | Where-Object { $_.name -like "*.vsix" } | Select-Object -First 1
    if ($asset) {
      $VsixPath = Join-Path $TmpDir $asset.name
      Write-Host "[pi-vscode] Downloading $($asset.browser_download_url)..."
      Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $VsixPath
    }
  } catch {
    Write-Host "[pi-vscode] No prebuilt release found; building from source..."
  }

  if (-not $VsixPath) {
    $SrcDir = Join-Path $TmpDir "repo"
    Write-Host "[pi-vscode] Cloning $RepoUrl (ref: $Ref)..."
    git clone --depth 1 --branch $Ref $RepoUrl $SrcDir
    Push-Location $SrcDir
    try {
      npm install --ignore-scripts --no-audit --no-fund
      npm --prefix webview-ui install --no-audit --no-fund
      npm run package
      $VsixPath = (Get-ChildItem -Filter "*.vsix" | Select-Object -First 1).FullName
    } finally {
      Pop-Location
    }
  }

  if (-not $VsixPath) {
    throw "Failed to produce .vsix package."
  }

  Write-Host "[pi-vscode] Installing extension into $CliBin..."
  & $CliBin --install-extension $VsixPath --force
  Write-Host "[pi-vscode] Installed pi-vscode successfully! Reload VS Code to start using Pi."
} finally {
  Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}
