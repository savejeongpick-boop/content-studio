# setup_cafe.ps1 - One-click installer/launcher for the Naver Cafe setup + first-posts pack.
#   - Install folder : C:\naver-cafe-setup  (cafe_setup.mjs, data\, tools\, logs\, state.json)
#   - Profiles used  : C:\myungli-profile (myungli cafe) / C:\savejeong-profile (savejeong cafe) - kept as-is
#   - Reuses existing playwright-core from C:\myungli-publisher or C:\savejeong-publisher (no heavy browser download)
#   - Steps: download pack -> node --check -> playwright-core check/reuse -> --selftest -> run selected cafe
#   - Safe to re-run: state.json, logs and profiles are preserved.
# Pure ASCII only (Windows PowerShell 5.1 safe).
#
# Usage (from any PowerShell):
#   powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe myungli
#   powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe savejeong
#   powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe all
# Optional switches: -Ref <branch> -PackBase <url> -SkipRun

param(
    [ValidateSet("myungli", "savejeong", "all")]
    [string]$Cafe = "all",
    [string]$Ref = "main",
    [string]$PackBase = "",
    [switch]$SkipRun
)

trap {
    Write-Host ""
    Write-Host ("SETUP FAILED: " + $_.Exception.Message) -ForegroundColor Red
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
$dataDir = Join-Path $baseDir "data"
$toolsDir = Join-Path $baseDir "tools"
$logsDir = Join-Path $baseDir "logs"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[1/8] Creating folders (state.json, logs and profiles are preserved)..." -ForegroundColor Cyan
foreach ($d in @($baseDir, $dataDir, $toolsDir, $logsDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
}
Write-Host ("  OK: " + $baseDir)

function Download-PackFile {
    param([string]$RelPath, [string]$DestPath)
    $url = $packBase + "/" + $RelPath
    $parent = Split-Path -Parent $DestPath
    if ($parent -and (-not (Test-Path $parent))) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $tmp = $DestPath + ".tmp"
    $done = $false
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing -TimeoutSec 60
            $done = $true
            break
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    if (-not $done) { throw ("Download failed: " + $url) }
    if (-not (Test-Path $tmp)) { throw ("Download failed: " + $url) }
    $size = (Get-Item $tmp).Length
    if ($size -lt 50) {
        Remove-Item -Path $tmp -Force -ErrorAction SilentlyContinue
        throw ("Downloaded file too small (" + $size + " bytes): " + $url)
    }
    Move-Item -Path $tmp -Destination $DestPath -Force
    Write-Host ("  OK " + $RelPath + " (" + $size + " bytes)") -ForegroundColor Gray
}

Write-Host "[2/8] Downloading pack (script + data + tools + README)..." -ForegroundColor Cyan
Download-PackFile -RelPath "cafe_setup.mjs" -DestPath (Join-Path $baseDir "cafe_setup.mjs")
Download-PackFile -RelPath "cafe_menu_setup.mjs" -DestPath (Join-Path $baseDir "cafe_menu_setup.mjs")
Download-PackFile -RelPath "cafe_banner_setup.mjs" -DestPath (Join-Path $baseDir "cafe_banner_setup.mjs")
Download-PackFile -RelPath "banners/caronda-banner-wide-v2.png" -DestPath (Join-Path $baseDir "banners\caronda-banner-wide-v2.png")
Download-PackFile -RelPath "banners/caronda-banner-square-v2.png" -DestPath (Join-Path $baseDir "banners\caronda-banner-square-v2.png")
Download-PackFile -RelPath "data/moneysidejobnote.json" -DestPath (Join-Path $dataDir "moneysidejobnote.json")
Download-PackFile -RelPath "data/savejeongins.json" -DestPath (Join-Path $dataDir "savejeongins.json")
Download-PackFile -RelPath "tools/build_data.mjs" -DestPath (Join-Path $toolsDir "build_data.mjs")
Download-PackFile -RelPath "tools/mock_browser.mjs" -DestPath (Join-Path $toolsDir "mock_browser.mjs")
Download-PackFile -RelPath "tools/mock_test.mjs" -DestPath (Join-Path $toolsDir "mock_test.mjs")
Download-PackFile -RelPath "tools/menu_mock_browser.mjs" -DestPath (Join-Path $toolsDir "menu_mock_browser.mjs")
Download-PackFile -RelPath "tools/menu_mock_test.mjs" -DestPath (Join-Path $toolsDir "menu_mock_test.mjs")
Download-PackFile -RelPath "tools/banner_mock_browser.mjs" -DestPath (Join-Path $toolsDir "banner_mock_browser.mjs")
Download-PackFile -RelPath "tools/banner_mock_test.mjs" -DestPath (Join-Path $toolsDir "banner_mock_test.mjs")
Download-PackFile -RelPath "README.md" -DestPath (Join-Path $baseDir "README.md")

# JSON sanity check
foreach ($jf in @("moneysidejobnote.json", "savejeongins.json")) {
    $jp = Join-Path $dataDir $jf
    $raw = [System.IO.File]::ReadAllText($jp, [System.Text.Encoding]::UTF8)
    $obj = $raw | ConvertFrom-Json
    if ($null -eq $obj.posts -or @($obj.posts).Count -lt 5) { throw ("data file is invalid: " + $jf) }
}
Write-Host "  data files OK (5 posts each)"

Write-Host "[3/8] Checking Node.js / npm / Google Chrome..." -ForegroundColor Cyan
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    throw "Node.js not found in PATH. Install Node.js 18 LTS from https://nodejs.org/ first, then run this installer again."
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
    Write-Host "           Install Chrome for best results: https://www.google.com/chrome/" -ForegroundColor Yellow
}

Write-Host "[4/8] Checking syntax (node --check)..." -ForegroundColor Cyan
$mjs = Join-Path $baseDir "cafe_setup.mjs"
$menuMjs = Join-Path $baseDir "cafe_menu_setup.mjs"
$bannerMjs = Join-Path $baseDir "cafe_banner_setup.mjs"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$chkOut = (& $nodeExe --check $mjs 2>&1 | Out-String)
$chkCode = $LASTEXITCODE
$chk2Out = (& $nodeExe --check (Join-Path $toolsDir "build_data.mjs") 2>&1 | Out-String)
$chk2Code = $LASTEXITCODE
$chk3Out = (& $nodeExe --check $menuMjs 2>&1 | Out-String)
$chk3Code = $LASTEXITCODE
$chk4Out = (& $nodeExe --check $bannerMjs 2>&1 | Out-String)
$chk4Code = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($chkCode -ne 0 -or $chk2Code -ne 0 -or $chk3Code -ne 0 -or $chk4Code -ne 0) {
    Write-Host $chkOut
    Write-Host $chk2Out
    Write-Host $chk3Out
    Write-Host $chk4Out
    throw "node --check failed."
}
Write-Host "  node --check OK"

Write-Host "[5/8] Locating playwright-core (reuse existing node_modules if present)..." -ForegroundColor Cyan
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
    $env:CAFE_SETUP_PLAYWRIGHT_DIR = $pwDir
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
        throw "playwright-core was not installed (node_modules\playwright-core missing)."
    }
    $env:CAFE_SETUP_PLAYWRIGHT_DIR = $baseDir
    Write-Host "  playwright-core installed in C:\naver-cafe-setup"
}

Write-Host "[6/8] Running --selftest (JSON, banned words, source blocks, idempotency)..." -ForegroundColor Cyan
$ErrorActionPreference = "Continue"
& $nodeExe $mjs --selftest
$selfCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($selfCode -ne 0) { throw ("--selftest failed (exit " + $selfCode + "). Fix the data and re-run.") }
$ErrorActionPreference = "Continue"
& $nodeExe $menuMjs --selftest
$menuSelfCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($menuSelfCode -ne 0) { throw ("cafe_menu_setup.mjs --selftest failed (exit " + $menuSelfCode + ").") }
$ErrorActionPreference = "Continue"
& $nodeExe $bannerMjs --selftest
$bannerSelfCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($bannerSelfCode -ne 0) { throw ("cafe_banner_setup.mjs --selftest failed (exit " + $bannerSelfCode + ").") }

Write-Host "[7/8] Current plan (no browser)..." -ForegroundColor Cyan
$ErrorActionPreference = "Continue"
& $nodeExe $mjs --plan --cafe $Cafe
$planCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($planCode -ne 0) { throw ("--plan failed (exit " + $planCode + ").") }

if ($SkipRun) {
    Write-Host "[8/8] -SkipRun: skipping live run." -ForegroundColor Yellow
    Write-Host "ALL READY (run manually: node C:\naver-cafe-setup\cafe_setup.mjs --cafe $Cafe)" -ForegroundColor Green
    exit 0
}

Write-Host "[8/8] Starting live run: cafe=" $Cafe -ForegroundColor Cyan
Write-Host "  A visible Chrome window will open. Follow the on-screen instructions (real-name check / create button / captcha are manual)." -ForegroundColor Yellow
$ErrorActionPreference = "Continue"
& $nodeExe $mjs --cafe $Cafe
$runCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"

Write-Host ""
if ($runCode -eq 0) {
    Write-Host ("ALL DONE - cafe run finished OK. Logs: " + $logsDir) -ForegroundColor Green
} elseif ($runCode -eq 2) {
    Write-Host "LOGIN REQUIRED - log in to Naver in the opened Chrome window, then run the same command again." -ForegroundColor Yellow
} elseif ($runCode -eq 4) {
    Write-Host "PROFILE BUSY - close all Chrome windows using that profile, then run the same command again." -ForegroundColor Yellow
} elseif ($runCode -eq 5) {
    Write-Host "CAFE NOT CONFIRMED - finish cafe creation in the window, then run the same command again." -ForegroundColor Yellow
} elseif ($runCode -eq 6) {
    Write-Host "CAPTCHA - solve it manually in the window, then run the same command again." -ForegroundColor Yellow
} else {
    Write-Host ("RUN FINISHED WITH EXIT " + $runCode + " - check logs\err_*.png and logs\diag_*.json in " + $logsDir) -ForegroundColor Yellow
}
Write-Host ("State file: " + (Join-Path $baseDir "state.json"))
exit $runCode
