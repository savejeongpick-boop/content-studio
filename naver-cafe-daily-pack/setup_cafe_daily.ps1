# setup_cafe_daily.ps1 - One-click installer for the Naver Cafe daily seed publisher (2 cafes, 4 posts/day each at 19/20/21/22h).
#   - Install folder : C:\naver-cafe-daily  (cafe_daily_publish.mjs, run_cafe_daily.ps1, data\, tools\, logs\, state.json)
#   - Profiles used  : C:\savejeong-profile for BOTH cafes (moneysidejobnote + savejeongins, savejeong account) - kept as-is
#   - Reuses existing playwright-core from C:\myungli-publisher / C:\savejeong-publisher / C:\naver-cafe-setup if present
#   - Steps: download pack -> JSON check -> node --check -> playwright-core check -> --selftest -> --plan -> register Task Scheduler
#   - Task Scheduler : "NaverCafeDailySeed" DAILY at 19:00, 20:00, 21:00, 22:00 (4 triggers) -> run_cafe_daily.ps1 (--cafe all: moneysidejobnote then savejeongins, both savejeong)
#   - Safe to re-run: state.json, logs and profiles are preserved. Other tasks are never modified.
# Pure ASCII only (Windows PowerShell 5.1 safe).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe_daily.ps1"
# Optional switches: -Ref <branch> -PackBase <url> -RunNow (publish one slot now) -NoSchedule

param(
    [string]$Ref = "main",
    [string]$PackBase = "",
    [switch]$RunNow,
    [switch]$NoSchedule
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

$packBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/" + $Ref + "/naver-cafe-daily-pack"
if ($PackBase -ne "") { $packBase = $PackBase.TrimEnd("/") }

$baseDir = "C:\naver-cafe-daily"
$dataDir = Join-Path $baseDir "data"
$toolsDir = Join-Path $baseDir "tools"
$logsDir = Join-Path $baseDir "logs"
$taskName = "NaverCafeDailySeed"
$triggerTimes = @("19:00", "20:00", "21:00", "22:00")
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

Write-Host "[2/8] Downloading pack (script + wrapper + queues + tools + benchmark + README)..." -ForegroundColor Cyan
Download-PackFile -RelPath "cafe_daily_publish.mjs" -DestPath (Join-Path $baseDir "cafe_daily_publish.mjs")
Download-PackFile -RelPath "run_cafe_daily.ps1" -DestPath (Join-Path $baseDir "run_cafe_daily.ps1")
Download-PackFile -RelPath "data/moneysidejobnote-queue.json" -DestPath (Join-Path $dataDir "moneysidejobnote-queue.json")
Download-PackFile -RelPath "data/savejeongins-queue.json" -DestPath (Join-Path $dataDir "savejeongins-queue.json")
Download-PackFile -RelPath "tools/mock_browser.mjs" -DestPath (Join-Path $toolsDir "mock_browser.mjs")
Download-PackFile -RelPath "tools/mock_test.mjs" -DestPath (Join-Path $toolsDir "mock_test.mjs")
Download-PackFile -RelPath "BENCHMARK-TOP3.md" -DestPath (Join-Path $baseDir "BENCHMARK-TOP3.md")
Download-PackFile -RelPath "README.md" -DestPath (Join-Path $baseDir "README.md")

Write-Host "[3/8] Checking queue JSON (12+ posts, 4 slots/day 19/20/21/22; last day may be shorter 19:00-prefix)..." -ForegroundColor Cyan
$slotOrder = @("19:00", "20:00", "21:00", "22:00")
foreach ($jf in @("moneysidejobnote-queue.json", "savejeongins-queue.json")) {
    $jp = Join-Path $dataDir $jf
    $raw = [System.IO.File]::ReadAllText($jp, [System.Text.Encoding]::UTF8)
    $obj = $raw | ConvertFrom-Json
    $cnt = @($obj.posts).Count
    if ($cnt -lt 12) { throw ("queue " + $jf + " post count is less than 12: " + $cnt) }
    $byDate = @{}
    $dates = @()
    foreach ($p in @($obj.posts)) {
        $d = [string]$p.slotDate
        $t = [string]$p.slotTime
        if ($dates -notcontains $d) { $dates += $d }
        if (-not $byDate.ContainsKey($d)) { $byDate[$d] = @() }
        $byDate[$d] += $t
        if ([string]::IsNullOrWhiteSpace([string]$p.board)) { throw ("queue " + $jf + " has a post without board: " + $p.id) }
        if ([string]::IsNullOrWhiteSpace([string]$p.title)) { throw ("queue " + $jf + " has a post without title: " + $p.id) }
    }
    $dates = @($dates | Sort-Object)
    if ($dates.Count -lt 3) { throw ("queue " + $jf + " slot dates are less than 3 days: " + $dates.Count) }
    for ($di = 0; $di -lt $dates.Count; $di++) {
        $d = $dates[$di]
        $times = @($byDate[$d] | Sort-Object)
        $nSlots = $times.Count
        $expect = @($slotOrder)
        if ($di -eq ($dates.Count - 1)) { $expect = @($slotOrder | Select-Object -First $nSlots) }
        if (($times -join ",") -ne ($expect -join ",")) { throw ("queue " + $jf + " " + $d + " slots are not 19/20/21/22 (last day may be a shorter 19:00-prefix): " + ($times -join ",")) }
    }
    Write-Host ("  OK " + $jf + ": " + $cnt + " posts, dates=" + ($dates -join ",")) -ForegroundColor Gray
}

Write-Host "[4/8] Checking Node.js / npm / Google Chrome..." -ForegroundColor Cyan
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

Write-Host "[5/8] Checking syntax (node --check)..." -ForegroundColor Cyan
$mjs = Join-Path $baseDir "cafe_daily_publish.mjs"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$chkOut = (& $nodeExe --check $mjs 2>&1 | Out-String)
$chkCode = $LASTEXITCODE
$chk2Out = (& $nodeExe --check (Join-Path $toolsDir "mock_browser.mjs") 2>&1 | Out-String)
$chk2Code = $LASTEXITCODE
$chk3Out = (& $nodeExe --check (Join-Path $toolsDir "mock_test.mjs") 2>&1 | Out-String)
$chk3Code = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($chkCode -ne 0 -or $chk2Code -ne 0 -or $chk3Code -ne 0) {
    Write-Host $chkOut
    Write-Host $chk2Out
    Write-Host $chk3Out
    throw "node --check failed."
}
Write-Host "  node --check OK"

Write-Host "[6/8] Locating playwright-core (reuse existing node_modules if present)..." -ForegroundColor Cyan
$pwOwners = @(
    (Join-Path $baseDir "node_modules\playwright-core\package.json"),
    "C:\myungli-publisher\node_modules\playwright-core\package.json",
    "C:\savejeong-publisher\node_modules\playwright-core\package.json",
    "C:\naver-cafe-setup\node_modules\playwright-core\package.json",
    "C:\ego-browser\node_modules\playwright-core\package.json"
)
$pwDir = $null
foreach ($pw in $pwOwners) {
    if (Test-Path $pw) { $pwDir = (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $pw))); break }
}
if ($pwDir) {
    $env:CAFE_DAILY_PLAYWRIGHT_DIR = $pwDir
    Write-Host ("  reuse playwright-core from " + $pwDir + " (no download)")
} else {
    if ($null -eq $npmExe) {
        throw "playwright-core not found and npm is missing. Reinstall Node.js 18 LTS (npm included) and re-run."
    }
    Write-Host "  playwright-core not found in existing publishers; installing playwright-core (no browser download)..."
    $pkgJson = Join-Path $baseDir "package.json"
    if (-not (Test-Path $pkgJson)) {
        [System.IO.File]::WriteAllText($pkgJson, '{ "name": "naver-cafe-daily", "private": true, "version": "1.0.0" }', $utf8NoBom)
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
    $env:CAFE_DAILY_PLAYWRIGHT_DIR = $baseDir
    Write-Host "  playwright-core installed in C:\naver-cafe-daily"
}

Write-Host "[7/8] Running --selftest and --plan (no browser)..." -ForegroundColor Cyan
$ErrorActionPreference = "Continue"
& $nodeExe $mjs --selftest
$selfCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($selfCode -ne 0) { throw ("--selftest failed (exit " + $selfCode + "). Fix the data and re-run.") }

$ErrorActionPreference = "Continue"
& $nodeExe $mjs --plan --cafe all
$planCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($planCode -ne 0) { throw ("--plan failed (exit " + $planCode + ").") }

Write-Host "[8/8] Registering Task Scheduler: $taskName (daily 19:00 / 20:00 / 21:00 / 22:00) ..." -ForegroundColor Cyan
$runPs1 = Join-Path $baseDir "run_cafe_daily.ps1"
if (-not $NoSchedule) {
    $argLine = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runPs1 + '"'
    $registered = $false
    try {
        $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argLine
        $triggers = @()
        foreach ($t in $triggerTimes) {
            $triggers += New-ScheduledTaskTrigger -Daily -At $t
        }
        $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
        if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        }
        Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $triggers -Settings $settings -Description "Naver Cafe daily seed publisher (moneysidejobnote + savejeongins) at 19:00/20:00/21:00/22:00; 1 post per cafe per run; both use savejeong account profile C:\savejeong-profile" | Out-Null
        $registered = $true
    } catch {
        Write-Host ("  Register-ScheduledTask failed (" + $_.Exception.Message + ") - trying schtasks.exe fallback...") -ForegroundColor Yellow
    }
    if (-not $registered) {
        $tr = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + $runPs1
        & schtasks.exe /Create /TN $taskName /TR $tr /SC DAILY /ST 19:00 /RI 60 /DU 03:00 /F | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw ("Could not register Task Scheduler task '" + $taskName + "'. Run this installer from an Administrator PowerShell window and retry.")
        }
    }
    $taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($null -eq $taskObj) { throw ("Task Scheduler task '" + $taskName + "' was not registered.") }
    $starts = @()
    foreach ($trg in @($taskObj.Triggers)) {
        try { if ($trg.StartBoundary) { $starts += ([string]$trg.StartBoundary) } } catch {}
    }
    $taskInfo = Get-ScheduledTaskInfo -TaskName $taskName
    Write-Host ("  Task registered: " + $taskName + " | triggers: " + @($taskObj.Triggers).Count + " | start: " + ($starts -join ", ")) -ForegroundColor Green
    Write-Host ("  Next run: " + $taskInfo.NextRunTime) -ForegroundColor Green

    Write-Host "[8b] Other tasks (READ-ONLY - never modified)..." -ForegroundColor Cyan
    $watch = @("NaverClipAutoUpload", "MyungliAutoPublish", "MyungliShoppingAuto", "SavejeongBlogAuto", "SocialAiVideoAuto")
    foreach ($tn in $watch) {
        $t = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
        if ($null -eq $t) { Write-Host ("  " + $tn + ": not found (skipped)") -ForegroundColor Gray; continue }
        $times = @()
        foreach ($tr in @($t.Triggers)) {
            try { if ($tr.StartBoundary) { $times += ([string]$tr.StartBoundary) } } catch {}
        }
        Write-Host ("  " + $tn + ": untouched | triggers: " + ($times -join ", ")) -ForegroundColor Gray
    }
} else {
    Write-Host "  -NoSchedule: Task Scheduler registration skipped." -ForegroundColor Yellow
}

# Final validation of files
$allOk = $true
$required = @(
    (Join-Path $baseDir "cafe_daily_publish.mjs"),
    (Join-Path $baseDir "run_cafe_daily.ps1"),
    (Join-Path $dataDir "moneysidejobnote-queue.json"),
    (Join-Path $dataDir "savejeongins-queue.json"),
    (Join-Path $toolsDir "mock_browser.mjs"),
    (Join-Path $toolsDir "mock_test.mjs"),
    (Join-Path $baseDir "BENCHMARK-TOP3.md"),
    (Join-Path $baseDir "README.md")
)
foreach ($f in $required) {
    if (-not (Test-Path $f)) { Write-Host ("  MISSING: " + $f) -ForegroundColor Red; $allOk = $false }
}
if (-not $allOk) { throw "Validation failed: see the MISSING items above." }

Write-Host ""
Write-Host ("ALL READY - naver cafe daily seed pack installed at " + $baseDir) -ForegroundColor Green
Write-Host ("  Queues: 12 + 22 posts (moneysidejobnote + savejeongins) | slots: 19:00 / 20:00 / 21:00 / 22:00 (KST, daily) | 1 post per cafe per run")
Write-Host ("  State : " + (Join-Path $baseDir "state.json"))
Write-Host ("  Logs  : " + (Join-Path $logsDir "cafe_daily_run.log"))
Write-Host ("  Schedule: " + $taskName + " (daily 19:00, 20:00, 21:00, 22:00)")
Write-Host ""
Write-Host "Useful commands:" -ForegroundColor Cyan
Write-Host ('  powershell -ExecutionPolicy Bypass -File "' + $runPs1 + '" -Plan')
Write-Host ('  powershell -ExecutionPolicy Bypass -File "' + $runPs1 + '" -SelfTest')
Write-Host ('  powershell -ExecutionPolicy Bypass -File "' + $runPs1 + '" -Cafe all -Now "2026-12-24 19:00"')
Write-Host ('  Unregister-ScheduledTask -TaskName ' + $taskName + ' -Confirm:$false')
Write-Host ""

if ($RunNow) {
    Write-Host "[RunNow] Publishing the current slot now (1 post per cafe)..." -ForegroundColor Cyan
    $ErrorActionPreference = "Continue"
    & $nodeExe $mjs --cafe all
    $runCode = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    Write-Host ("RunNow exit=" + $runCode)
    exit $runCode
}
exit 0
