# run_cafe_design.ps1 - One-click runner for cafe_design_setup.mjs
#   (Naver Cafe x2 decoration pack: title banner + cafe gate + representative icon)
#
#   - Install folder : C:\naver-cafe-setup  (cafe_design_setup.mjs, assets\design\, logs\, state.json)
#   - Profiles used  : C:\myungli-profile (myungli cafe) / C:\savejeong-profile (savejeong cafe) - kept as-is
#   - Steps: download script + 6 PNGs from raw GitHub -> node --check -> --selftest -> run selected cafe/part
#   - Existing files (cafe_setup.mjs / cafe_menu_setup.mjs / cafe_banner_setup.mjs / state.json) are NOT touched.
#   - Pure ASCII only (Windows PowerShell 5.1 safe). UTF-8 friendly output.
#
# Usage (copy-paste one line in PowerShell):
#   [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/run_cafe_design.ps1" -OutFile "$env:TEMP\run_cafe_design.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\run_cafe_design.ps1" -Cafe all -Part all
#
# Switches:
#   -Cafe  all|myungli|savejeong      (default all)
#   -Part  all|title|gate|icon        (default all)
#   -DryRun                           explore pages only (no upload / no save)
#   -ReplaceTitle                     force replacing an existing title (IRREVERSIBLE - title cannot be removed once applied)
#   -Ref   <branch>                   (default main)
#   -PackBase <url>                   override raw base url
#   -LocalDir <path>                  skip download; run from a local git-pulled naver-cafe-setup-pack folder
#   -SkipSelftest                     skip --selftest
#
# Exit codes: 0 OK | 1 error | 2 login required | 3 PNG asset missing | 4 browser busy/failed
#             7 UI selector failed (diag_design_*.json + err_design_*.png) | 8 save unverified | 9 title blocked

param(
    [ValidateSet("myungli", "savejeong", "all")]
    [string]$Cafe = "all",
    [ValidateSet("all", "title", "gate", "icon")]
    [string]$Part = "all",
    [switch]$DryRun,
    [switch]$ReplaceTitle,
    [string]$Ref = "main",
    [string]$PackBase = "",
    [string]$LocalDir = "",
    [switch]$SkipSelftest
)

trap {
    Write-Host ""
    Write-Host ("RUN FAILED: " + $_.Exception.Message) -ForegroundColor Red
    Write-Host "Fix the problem above and run the command again." -ForegroundColor Yellow
    exit 1
}

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { $OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { cmd /c "chcp 65001 >nul" 2>$null | Out-Null } catch {}

$packBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/" + $Ref + "/naver-cafe-setup-pack"
if ($PackBase -ne "") { $packBase = $PackBase.TrimEnd("/") }

$baseDir = "C:\naver-cafe-setup"
$assetDir = Join-Path $baseDir "assets\design"
$toolsDir = Join-Path $baseDir "tools"
$logsDir = Join-Path $baseDir "logs"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$scriptPath = Join-Path $baseDir "cafe_design_setup.mjs"

$designFiles = @(
    "myungli-title-1080x260.png",
    "myungli-gate-860x380.png",
    "myungli-icon-300.png",
    "savejeong-title-1080x260.png",
    "savejeong-gate-860x380.png",
    "savejeong-icon-300.png"
)

function Download-PackFile {
    param([string]$RelPath, [string]$DestPath)
    $url = $packBase + "/" + $RelPath
    $parent = Split-Path -Parent $DestPath
    if ($parent -and (-not (Test-Path $parent))) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $tmp = $DestPath + ".tmp"
    $done = $false
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing -TimeoutSec 90
            $done = $true
            break
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    if (-not $done) { throw ("Download failed: " + $url) }
    if (-not (Test-Path $tmp)) { throw ("Download failed: " + $url) }
    $size = (Get-Item $tmp).Length
    $minSize = 100
    if ($RelPath -like "*.png") { $minSize = 50000 }
    if ($size -lt $minSize) {
        Remove-Item -Path $tmp -Force -ErrorAction SilentlyContinue
        throw ("Downloaded file too small (" + $size + " bytes): " + $url)
    }
    Move-Item -Path $tmp -Destination $DestPath -Force
    Write-Host ("  OK " + $RelPath + " (" + $size + " bytes)") -ForegroundColor Gray
}

if ($LocalDir -ne "") {
    $localRoot = $LocalDir.TrimEnd("\")
    $scriptPath = Join-Path $localRoot "cafe_design_setup.mjs"
    if (-not (Test-Path $scriptPath)) { throw ("cafe_design_setup.mjs not found in LocalDir: " + $localRoot) }
    $assetDir = Join-Path $localRoot "assets\design"
    Write-Host ("[1/6] LocalDir mode: " + $localRoot + " (no download)") -ForegroundColor Cyan
} else {
    Write-Host "[1/6] Creating folders (state.json, logs and profiles are preserved)..." -ForegroundColor Cyan
    foreach ($d in @($baseDir, $assetDir, $toolsDir, $logsDir)) {
        if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
    }
    Write-Host ("  OK: " + $baseDir)

    Write-Host "[2/6] Downloading cafe_design_setup.mjs + 6 PNGs (assets\design)..." -ForegroundColor Cyan
    Download-PackFile -RelPath "cafe_design_setup.mjs" -DestPath $scriptPath
    foreach ($f in $designFiles) {
        Download-PackFile -RelPath ("assets/design/" + $f) -DestPath (Join-Path $assetDir $f)
    }
}

Write-Host "[3/6] Checking Node.js / npm / Google Chrome..." -ForegroundColor Cyan
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    throw "Node.js not found in PATH. Install Node.js 18 LTS from https://nodejs.org/ first, then run this again."
}
$nodeExe = $nodeCmd.Source
$nodeVer = ([string](& $nodeExe -v 2>&1 | Out-String)).Trim()
$major = 0
if ($nodeVer -match "v([0-9]+)") { $major = [int]$Matches[1] }
if ($major -lt 18) {
    throw ("Node.js 18+ is required, but found " + $nodeVer + ". Install Node.js 18 LTS from https://nodejs.org/ and re-run.")
}
Write-Host ("  node " + $nodeVer + " (" + $nodeExe + ")")

$npmExe = $null
$npmCmdObj = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($null -eq $npmCmdObj) { $npmCmdObj = Get-Command npm -ErrorAction SilentlyContinue }
if ($null -ne $npmCmdObj) { $npmExe = $npmCmdObj.Source }

$chromeCands = New-Object System.Collections.Generic.List[string]
if ($env:ProgramFiles) { [void]$chromeCands.Add((Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe")) }
$pf86 = [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")
if ($pf86) { [void]$chromeCands.Add((Join-Path $pf86 "Google\Chrome\Application\chrome.exe")) }
if ($env:LOCALAPPDATA) { [void]$chromeCands.Add((Join-Path $env:LOCALAPPDATA "Google\Chrome\Application\chrome.exe")) }
$chromeFound = $false
foreach ($c in $chromeCands) { if (Test-Path $c) { $chromeFound = $true; break } }
if ($chromeFound) {
    Write-Host "  Google Chrome found (system Chrome will be used)"
} else {
    Write-Host "  WARNING: Google Chrome not found. The script will try Microsoft Edge instead." -ForegroundColor Yellow
}

Write-Host "[4/6] Checking syntax (node --check)..." -ForegroundColor Cyan
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$chkOut = (& $nodeExe --check $scriptPath 2>&1 | Out-String)
$chkCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($chkCode -ne 0) {
    Write-Host $chkOut
    throw "node --check failed."
}
Write-Host "  node --check OK"

Write-Host "[5/6] Locating playwright-core (reuse existing node_modules if present)..." -ForegroundColor Cyan
$pwOwners = @(
    (Join-Path $baseDir "node_modules\playwright-core\package.json"),
    "C:\myungli-publisher\node_modules\playwright-core\package.json",
    "C:\savejeong-publisher\node_modules\playwright-core\package.json",
    "C:\ego-browser\node_modules\playwright-core\package.json"
)
$pwDir = $null
foreach ($pw in $pwOwners) {
    if (Test-Path $pw) { $pwDir = (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $pw))); break }
}
if ($pwDir) {
    $env:CAFE_DESIGN_PLAYWRIGHT_DIR = $pwDir
    Write-Host ("  reuse playwright-core from " + $pwDir + " (no download)")
} else {
    if ($null -eq $npmExe) {
        throw "playwright-core not found and npm is missing. Reinstall Node.js 18 LTS (npm included) and re-run."
    }
    Write-Host "  playwright-core not found in existing publishers; installing playwright-core (no browser download)..."
    $pkgJson = Join-Path $baseDir "package.json"
    if (-not (Test-Path $pkgJson)) {
        [System.IO.File]::WriteAllText($pkgJson, '{ "name": "naver-cafe-setup", "private": true, "version": "1.0.0" }', $utf8NoBom)
    }
    $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1"
    Push-Location $baseDir
    try {
        $ErrorActionPreference = "Continue"
        $npmOut = (& $npmExe install playwright-core --no-audit --no-fund "--loglevel=error" 2>&1 | Out-String)
        $npmCode = $LASTEXITCODE
        $ErrorActionPreference = "Stop"
    } finally {
        Pop-Location
    }
    if ($npmCode -ne 0) {
        Write-Host $npmOut
        throw ("npm install playwright-core failed (exit " + $npmCode + "). Check the internet connection and re-run.")
    }
    if (-not (Test-Path (Join-Path $baseDir "node_modules\playwright-core\package.json"))) {
        throw "playwright-core was not installed (node_modules/playwright-core missing)."
    }
    $env:CAFE_DESIGN_PLAYWRIGHT_DIR = $baseDir
    Write-Host "  playwright-core installed in C:\naver-cafe-setup"
}

if (-not $SkipSelftest) {
    Write-Host "[6a/6] Running --selftest..." -ForegroundColor Cyan
    $ErrorActionPreference = "Continue"
    & $nodeExe $scriptPath --selftest
    $selfCode = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($selfCode -ne 0) { throw ("--selftest failed (exit " + $selfCode + "). Check assets\design\ PNGs and re-run.") }
}

$runArgs = @($scriptPath, "--cafe", $Cafe, "--part", $Part)
if ($DryRun) { $runArgs += "--dry-run" }
if ($ReplaceTitle) { $runArgs += "--replace-title" }

Write-Host ("[6b/6] Running: cafe=" + $Cafe + " part=" + $Part + " dryRun=" + [string]$DryRun + " replaceTitle=" + [string]$ReplaceTitle) -ForegroundColor Cyan
Write-Host "  A visible Chrome window opens with the existing profile (C:\myungli-profile / C:\savejeong-profile)." -ForegroundColor Yellow
$ErrorActionPreference = "Continue"
& $nodeExe @runArgs
$runCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"

Write-Host ""
if ($runCode -eq 0) {
    Write-Host ("ALL DONE - design run finished OK. Logs: " + $logsDir) -ForegroundColor Green
} elseif ($runCode -eq 2) {
    Write-Host "LOGIN REQUIRED - log in to Naver with that Chrome profile once, then run the same command again." -ForegroundColor Yellow
} elseif ($runCode -eq 3) {
    Write-Host "ASSET MISSING - assets\design PNGs are missing. Re-run this script without -LocalDir to download them." -ForegroundColor Yellow
} elseif ($runCode -eq 4) {
    Write-Host "PROFILE BUSY / BROWSER FAILED - close all Chrome windows using that profile, then run the same command again." -ForegroundColor Yellow
} elseif ($runCode -eq 7) {
    Write-Host ("UI FAILED - check logs\diag_design_*.json and logs\err_design_*.png in " + $logsDir) -ForegroundColor Yellow
} elseif ($runCode -eq 8) {
    Write-Host ("SAVE UNVERIFIED - the save signal appeared but reload check failed. Check the cafe admin screen manually. Logs: " + $logsDir) -ForegroundColor Yellow
} elseif ($runCode -eq 9) {
    Write-Host "TITLE BLOCKED - an existing title was found that is not proven to be ours (title cannot be removed once applied)." -ForegroundColor Yellow
    Write-Host "  If you really want to replace it, add -ReplaceTitle (this cannot be undone)." -ForegroundColor Yellow
} else {
    Write-Host ("RUN FINISHED WITH EXIT " + $runCode + " - check logs\ in " + $logsDir) -ForegroundColor Yellow
}
Write-Host ("State file: " + (Join-Path $baseDir "state.json"))
exit $runCode
