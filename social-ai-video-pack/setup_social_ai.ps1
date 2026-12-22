# setup_social_ai.ps1 - One-click installer/runner for the AI-video social auto-uploader
#   (Instagram Reels @savejeong.pick / Threads @savejeong.pick / X @Savejeong3).
#   - Install folder : C:\social-ai-publisher  (publish_social_ai.mjs, run_social_ai.ps1, queue.json, state.json, media\, logs\)
#   - Browser profile: C:\social-ai-profile    (ONLY for this pack; NEVER touches C:\myungli-profile, C:\savejeong-profile, C:\naver-publisher)
#   - Default run    : install + validate + upload NOW (--now --platform all).
#                      If a platform is not logged in, a visible Chrome window opens; log in there within 180s per platform.
#                      Cookies are stored in C:\social-ai-profile so later runs log in automatically.
#   - -Schedule      : register Windows Task Scheduler "SocialAiVideoAuto" DAILY 15:00 (safe 4-6h gap from the 10:30/19:30 carousels)
#                      and run a login check (-LoginOnly). Does NOT upload immediately unless -RunNow is also passed.
#   - -Schedule -RunNow : schedule AND upload now.
#   - -SkipRun       : install + validate only (no login check, no upload).
# Pure ASCII only (Windows PowerShell 5.1 safe). Run from an Administrator PowerShell window.
# Optional: -Ref <branch>, -PackBase <url>

param(
    [string]$Ref = "main",
    [string]$PackBase = "",
    [switch]$Schedule,
    [switch]$RunNow,
    [switch]$SkipRun
)

trap {
    Write-Host ""
    Write-Host ("INSTALL FAILED: " + $_.Exception.Message) -ForegroundColor Red
    Write-Host "Fix the problem above and run the installer again." -ForegroundColor Yellow
    exit 1
}

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { $OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$packBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/" + $Ref + "/social-ai-video-pack"
if ($PackBase -ne "") { $packBase = $PackBase.TrimEnd("/") }

$baseDir = "C:\social-ai-publisher"
$logsDir = Join-Path $baseDir "logs"
$mediaDir = Join-Path $baseDir "media"
$profileDir = "C:\social-ai-profile"
$taskName = "SocialAiVideoAuto"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[1/9] Creating folders (existing files and browser profile are preserved)..." -ForegroundColor Cyan
foreach ($d in @($baseDir, $logsDir, $mediaDir, $profileDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
}
Write-Host ("  OK: " + $baseDir + " , " + $profileDir + " (profile kept as-is)")

function Download-PackFile {
    param([string]$RelPath, [string]$DestPath, [long]$MinBytes = 50)
    $url = $packBase + "/" + $RelPath
    $parent = Split-Path -Parent $DestPath
    if ($parent -and (-not (Test-Path $parent))) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $tmp = $DestPath + ".tmp"
    $done = $false
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing -TimeoutSec 300
            $done = $true
            break
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    if (-not $done) { throw ("Download failed: " + $url) }
    if (-not (Test-Path $tmp)) { throw ("Download failed: " + $url) }
    $size = (Get-Item $tmp).Length
    if ($size -lt $MinBytes) {
        Remove-Item -Path $tmp -Force -ErrorAction SilentlyContinue
        throw ("Downloaded file too small (" + $size + " bytes, need " + $MinBytes + "): " + $url)
    }
    Move-Item -Path $tmp -Destination $DestPath -Force
    Write-Host ("  OK " + $RelPath + " (" + $size + " bytes)") -ForegroundColor Gray
    return $size
}

Write-Host "[2/9] Downloading script pack (uploader + wrapper + queue + README + media)..." -ForegroundColor Cyan
$queuePath = Join-Path $baseDir "queue.json"
if (Test-Path $queuePath) { Copy-Item -Path $queuePath -Destination ($queuePath + ".bak") -Force }
Download-PackFile -RelPath "publish_social_ai.mjs" -DestPath (Join-Path $baseDir "publish_social_ai.mjs") | Out-Null
Download-PackFile -RelPath "run_social_ai.ps1" -DestPath (Join-Path $baseDir "run_social_ai.ps1") | Out-Null
Download-PackFile -RelPath "README.md" -DestPath (Join-Path $baseDir "README.md") | Out-Null
Download-PackFile -RelPath "queue.json" -DestPath $queuePath | Out-Null

$queueRaw = [System.IO.File]::ReadAllText($queuePath, [System.Text.Encoding]::UTF8)
$queue = $queueRaw | ConvertFrom-Json
if ($null -eq $queue.items) { throw "queue.json has no items array." }
$itemCount = 0
foreach ($it in @($queue.items)) {
    $itemCount = $itemCount + 1
    $fileRel = ([string]$it.file).Replace("\", "/").Trim("/")
    $fileRel = $fileRel -replace "/+", "/"
    if (-not $fileRel.StartsWith("media/")) { throw ("Unexpected item.file path (must be under media/): " + $fileRel) }
    $dest = Join-Path $baseDir ($fileRel.Replace("/", "\"))
    $minB = [long]10000
    $expectedB = [long]0
    if ($null -ne $it.expected -and $null -ne $it.expected.bytes) {
        $expectedB = [long]$it.expected.bytes
        $minB = $expectedB
    }
    $gotB = Download-PackFile -RelPath $fileRel -DestPath $dest -MinBytes $minB
    if (($expectedB -gt 0) -and ($gotB -ne $expectedB)) {
        throw ("Media size mismatch for " + $fileRel + ": got " + $gotB + " bytes, expected " + $expectedB)
    }
}
Write-Host ("  items in queue: " + $itemCount)

Write-Host "[3/9] Checking Node.js / npm / Google Chrome..." -ForegroundColor Cyan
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

$npmCmdObj = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($null -eq $npmCmdObj) { $npmCmdObj = Get-Command npm -ErrorAction SilentlyContinue }
if ($null -eq $npmCmdObj) {
    throw "npm not found in PATH. Reinstall Node.js 18 LTS (npm is included) and re-run."
}
$npmExe = $npmCmdObj.Source
Write-Host ("  npm " + ([string](& $npmExe -v 2>&1 | Out-String)).Trim())

$chromeCands = New-Object System.Collections.Generic.List[string]
if ($env:ProgramFiles) { [void]$chromeCands.Add((Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe")) }
$pf86 = [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")
if ($pf86) { [void]$chromeCands.Add((Join-Path $pf86 "Google\Chrome\Application\chrome.exe")) }
if ($env:LOCALAPPDATA) { [void]$chromeCands.Add((Join-Path $env:LOCALAPPDATA "Google\Chrome\Application\chrome.exe")) }
$chromeFound = $false
foreach ($c in $chromeCands) {
    if (Test-Path $c) { $chromeFound = $true; break }
}
if ($chromeFound) {
    Write-Host "  Google Chrome found (system Chrome will be used; no browser download)"
} else {
    Write-Host "  WARNING: Google Chrome not found. The uploader will try Microsoft Edge instead." -ForegroundColor Yellow
    Write-Host "           Install Chrome for best results: https://www.google.com/chrome/" -ForegroundColor Yellow
}

Write-Host "[4/9] Installing playwright-core into $baseDir ..." -ForegroundColor Cyan
$pwPath = Join-Path $baseDir "node_modules\playwright-core\package.json"
if (Test-Path $pwPath) {
    Write-Host "  playwright-core already installed in $baseDir (kept)"
} else {
    $pkgJson = Join-Path $baseDir "package.json"
    if (-not (Test-Path $pkgJson)) {
        $pkg = '{ "name": "social-ai-publisher", "private": true, "version": "1.0.0" }'
        [System.IO.File]::WriteAllText($pkgJson, $pkg, $utf8NoBom)
    }
    $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1"
    Push-Location $baseDir
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        $npmOut = (& $npmExe install playwright-core --no-audit --no-fund "--loglevel=error" 2>&1 | Out-String)
        $npmCode = $LASTEXITCODE
        $ErrorActionPreference = $prevPref
    } finally {
        Pop-Location
    }
    if ($npmCode -ne 0) {
        Write-Host $npmOut
        throw ("npm install playwright-core failed (exit " + $npmCode + "). Check the internet connection and re-run.")
    }
    if (-not (Test-Path $pwPath)) { throw "playwright-core was not installed (node_modules\playwright-core missing)." }
    Write-Host "  playwright-core installed" -ForegroundColor Green
}
$pwVer = ""
try { $pwVer = ([string](([System.IO.File]::ReadAllText($pwPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).version)) } catch {}
Write-Host ("  playwright-core " + $pwVer)

Write-Host "[5/9] Preparing state.json (existing publish history is preserved)..." -ForegroundColor Cyan
$statePath = Join-Path $baseDir "state.json"
if (-not (Test-Path $statePath)) {
    $stateInit = '{ "schema": 1, "pack": "social-ai-video-pack", "updatedAt": null, "lastPublishedAt": null, "items": {}, "history": [] }'
    [System.IO.File]::WriteAllText($statePath, $stateInit, $utf8NoBom)
    Write-Host "  state.json created (empty publish history)"
} else {
    Write-Host "  state.json kept (existing per-platform publish history preserved - duplicate guard)"
}

Write-Host "[6/9] Validating script + queue (node --check / --selftest / --plan)..." -ForegroundColor Cyan
$mjs = Join-Path $baseDir "publish_social_ai.mjs"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$checkOut = (& $nodeExe --check $mjs 2>&1 | Out-String)
$checkCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($checkCode -ne 0) {
    Write-Host $checkOut
    throw "publish_social_ai.mjs syntax check (node --check) failed."
}
Write-Host "  node --check OK"

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$selfOut = (& $nodeExe $mjs --selftest 2>&1 | Out-String)
$selfCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host ("  " + (($selfOut.Trim() -split "`r?`n") -join " "))
if ($selfCode -ne 0) { throw "queue selftest failed (see message above)." }

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$planOut = (& $nodeExe $mjs --plan 2>&1 | Out-String)
$planCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host "  --plan:"
foreach ($pl in ($planOut.Trim() -split "`r?`n")) {
    if ($pl.Trim().Length -gt 0) { Write-Host ("    " + $pl.TrimEnd()) -ForegroundColor Gray }
}
if ($planCode -ne 0) { throw "publish_social_ai.mjs --plan failed." }

$runPs1 = Join-Path $baseDir "run_social_ai.ps1"
if ($Schedule) {
    Write-Host "[7/9] Registering Task Scheduler: $taskName (daily 15:00, 1 trigger) ..." -ForegroundColor Cyan
    $argLine = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runPs1 + '"'
    $registered = $false
    try {
        $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argLine
        $trigger = New-ScheduledTaskTrigger -Daily -At "15:00"
        $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)
        if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        }
        Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "AI video social auto upload daily 15:00 (Instagram Reels / Threads / X; dedicated Playwright profile C:\social-ai-profile; never touches clip/myungli/savejeong tasks)" | Out-Null
        $registered = $true
    } catch {
        Write-Host ("  Register-ScheduledTask failed (" + $_.Exception.Message + ") - trying schtasks.exe fallback...") -ForegroundColor Yellow
    }
    if (-not $registered) {
        $tr = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + $runPs1
        & schtasks.exe /Create /TN $taskName /TR $tr /SC DAILY /ST 15:00 /F | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw ("Could not register Task Scheduler task '" + $taskName + "'. Run this installer from an Administrator PowerShell window and retry.")
        }
    }
    $taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($null -eq $taskObj) { throw ("Task Scheduler task '" + $taskName + "' was not registered.") }
    $triggerCount = @($taskObj.Triggers).Count
    $taskInfo = Get-ScheduledTaskInfo -TaskName $taskName
    Write-Host ("  Task registered: " + $taskName + " | triggers: " + $triggerCount + " (daily 15:00) | next run: " + $taskInfo.NextRunTime) -ForegroundColor Green
} else {
    Write-Host "[7/9] Task Scheduler not changed (pass -Schedule to register daily 15:00 upload)..." -ForegroundColor Cyan
}

Write-Host "[7b/9] Checking existing tasks (READ-ONLY - never modified)..." -ForegroundColor Cyan
$watch = @("NaverClipAutoUpload", "MyungliAutoPublish", "MyungliShoppingAuto", "SavejeongBlogAuto")
foreach ($tn in $watch) {
    $t = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
    if ($null -eq $t) { Write-Host ("  " + $tn + ": not found (skipped)") -ForegroundColor Gray; continue }
    $times = @()
    foreach ($trg in @($t.Triggers)) {
        try { if ($trg.StartBoundary) { $times += ([string]$trg.StartBoundary) } } catch {}
    }
    Write-Host ("  " + $tn + ": untouched | triggers: " + ($times -join ", ")) -ForegroundColor Gray
}

# Final validation of files
$allOk = $true
$required = @(
    $mjs,
    $runPs1,
    $queuePath,
    $statePath,
    (Join-Path $baseDir "node_modules\playwright-core\package.json")
)
foreach ($f in $required) {
    if (-not (Test-Path $f)) { Write-Host ("  MISSING: " + $f) -ForegroundColor Red; $allOk = $false }
}
foreach ($it in @($queue.items)) {
    $fileRel = ([string]$it.file).Replace("\", "/").Trim("/")
    $dest = Join-Path $baseDir ($fileRel.Replace("/", "\"))
    if (-not (Test-Path $dest)) {
        Write-Host ("  MISSING: " + $dest) -ForegroundColor Red
        $allOk = $false
    } elseif ((Get-Item $dest).Length -lt 10000) {
        Write-Host ("  EMPTY: " + $dest) -ForegroundColor Red
        $allOk = $false
    }
}
if (-not $allOk) { throw "Validation failed: see the MISSING items above." }

$firstItem = @($queue.items)[0]
Write-Host ""
Write-Host ("ALL READY (install) - AI video social uploader installed at " + $baseDir) -ForegroundColor Green
Write-Host ("  Queue: " + $itemCount + " item(s) | first: " + $firstItem.id + " publishAfter=" + $firstItem.publishAfter)
Write-Host ("  State: " + $statePath + " | Profile: " + $profileDir + " (this pack only; other profiles untouched)")
Write-Host ("  Log: " + (Join-Path $logsDir "social_ai_run.log"))
if ($Schedule) { Write-Host ("  Schedule: " + $taskName + " daily 15:00") } else { Write-Host "  Schedule: not registered (re-run with -Schedule for daily 15:00)" }
Write-Host ""

if ($SkipRun) {
    Write-Host "SkipRun set: login check and upload were NOT run." -ForegroundColor Yellow
    exit 0
}

if ($Schedule -and (-not $RunNow)) {
    Write-Host "[8/9] Checking platform logins now (if logged out, a visible Chrome window opens; log in within 180s per platform)..." -ForegroundColor Cyan
    $loginExit = 99
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runPs1 -LoginOnly -Platform all
    $loginExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    Write-Host ""
    if ($loginExit -eq 0) {
        Write-Host "LOGIN OK: Instagram / Threads / X sessions are saved in C:\social-ai-profile." -ForegroundColor Green
        Write-Host ("[9/9] Upload will run automatically at 15:00 via " + $taskName + ". (To upload right now, run: powershell -ExecutionPolicy Bypass -File """ + $runPs1 + """ -Now)")
        Write-Host "ALL DONE - scheduled uploader is LIVE." -ForegroundColor Green
        exit 0
    } else {
        Write-Host ("LOGIN NOT CONFIRMED (exit " + $loginExit + "). See " + (Join-Path $logsDir "social_ai_run.log") + " and logs\err_*.png.") -ForegroundColor Yellow
        Write-Host ("The 15:00 task is registered. After logging in, run: powershell -ExecutionPolicy Bypass -File """ + $runPs1 + """ -LoginOnly")
        exit $loginExit
    }
}

Write-Host "[8/9] Uploading now (--now --platform all). If a platform is not logged in, a visible Chrome window opens; log in there within 180s per platform)..." -ForegroundColor Cyan
Write-Host "      NOTE: --now ignores publishAfter (15:00). Already-published platforms are skipped via state.json (no duplicate uploads)." -ForegroundColor Yellow
$pubExit = 99
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runPs1 -Now -Platform all
$pubExit = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host ""
if ($pubExit -eq 0) {
    Write-Host "ALL DONE - upload finished (see the log lines above for each platform)." -ForegroundColor Green
    Write-Host ("  Next auto run: " + $(if ($Schedule) { $taskName + " daily 15:00" } else { "not scheduled (-Schedule to register)" }) + " | log: " + (Join-Path $logsDir "social_ai_run.log"))
    exit 0
} elseif ($pubExit -eq 4) {
    Write-Host "UPLOAD STEP STOPPED: PROFILE_BUSY (close the open C:\social-ai-profile Chrome window and re-run)." -ForegroundColor Yellow
    exit 4
} else {
    Write-Host ("UPLOAD FAILED (exit " + $pubExit + "). Check " + (Join-Path $logsDir "social_ai_run.log") + ", logs\last-run.json and logs\err_<platform>_*.png for the failed platform.") -ForegroundColor Red
    Write-Host "Successful platforms are already recorded in state.json and will NOT be uploaded again."
    exit 1
}
