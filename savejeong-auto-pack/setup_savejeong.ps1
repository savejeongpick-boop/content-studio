# setup_savejeong.ps1 - One-click installer for the independent savejeong Naver blog Playwright auto-publisher.
#   - Install folder : C:\savejeong-publisher  (publish_savejeong.mjs, run_savejeong.ps1, queue.json, state.json, posts\, logs\)
#   - Browser profile: C:\savejeong-profile    (used ONLY for savejeong blog; NEVER touches myungli profile C:\myungli-profile or C:\naver-publisher)
#   - Registers Windows Task Scheduler "SavejeongBlogAuto" DAILY 09:00 (1 trigger) - does NOT modify NaverClipAutoUpload / MyungliAutoPublish / MyungliShoppingAuto
#   - After install: checks Naver login (opens a visible Chrome login window if the session is gone, waits up to 180s) and publishes today's A1 post immediately (state.json duplicate guard skips if already published today)
#   - Safe to re-run: existing state.json + C:\savejeong-profile (savejeong login) are preserved. queue.json is backed up to queue.json.bak before refresh.
# Pure ASCII only (Windows PowerShell 5.1 safe). Run from an Administrator PowerShell window.
# Optional switches: -SkipPostInstall (install + schedule only, do not check login / publish now), -Ref <branch>, -PackBase <url>

param(
    [string]$Ref = "main",
    [string]$PackBase = "",
    [switch]$SkipPostInstall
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

$packBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/" + $Ref + "/savejeong-auto-pack"
if ($PackBase -ne "") { $packBase = $PackBase.TrimEnd("/") }

$baseDir = "C:\savejeong-publisher"
$logsDir = Join-Path $baseDir "logs"
$postsDir = Join-Path $baseDir "posts"
$profileDir = "C:\savejeong-profile"
$taskName = "SavejeongBlogAuto"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[1/9] Creating folders (existing files and browser profile are preserved)..." -ForegroundColor Cyan
foreach ($d in @($baseDir, $logsDir, $postsDir, $profileDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
}
Write-Host ("  OK: " + $baseDir + " , " + $profileDir + " (profile kept as-is)")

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

Write-Host "[2/9] Downloading script pack (publisher + wrapper + queue + posts + images)..." -ForegroundColor Cyan
$queuePath = Join-Path $baseDir "queue.json"
if (Test-Path $queuePath) { Copy-Item -Path $queuePath -Destination ($queuePath + ".bak") -Force }
Download-PackFile -RelPath "publish_savejeong.mjs" -DestPath (Join-Path $baseDir "publish_savejeong.mjs")
Download-PackFile -RelPath "run_savejeong.ps1" -DestPath (Join-Path $baseDir "run_savejeong.ps1")
Download-PackFile -RelPath "queue.json" -DestPath $queuePath

$queueRaw = [System.IO.File]::ReadAllText($queuePath, [System.Text.Encoding]::UTF8)
$queue = $queueRaw | ConvertFrom-Json
if ($null -eq $queue.posts) { throw "queue.json has no posts array." }
$postCount = 0
foreach ($p in @($queue.posts)) {
    $postCount = $postCount + 1
    $dirRel = ([string]$p.dir).Replace("\", "/").Trim("/")
    $dirRel = $dirRel -replace "/+", "/"
    if (-not $dirRel.StartsWith("posts/")) { $dirRel = "posts/" + $dirRel }
    $dirAbs = Join-Path $baseDir ($dirRel.Replace("/", "\"))
    Download-PackFile -RelPath ($dirRel + "/post.json") -DestPath (Join-Path $dirAbs "post.json")
    foreach ($img in @($p.images)) {
        $imgName = [string]$img
        Download-PackFile -RelPath ($dirRel + "/" + $imgName) -DestPath (Join-Path $dirAbs $imgName)
    }
}
Write-Host ("  posts in queue: " + $postCount)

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

$npmExe = $null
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
    Write-Host "  WARNING: Google Chrome not found. The publisher will try Microsoft Edge instead." -ForegroundColor Yellow
    Write-Host "           Install Chrome for best results: https://www.google.com/chrome/" -ForegroundColor Yellow
}

Write-Host "[4/9] Installing playwright-core into $baseDir ..." -ForegroundColor Cyan
$pwPath = Join-Path $baseDir "node_modules\playwright-core\package.json"
if (Test-Path $pwPath) {
    Write-Host "  playwright-core already installed in $baseDir (kept)"
} else {
    $pkgJson = Join-Path $baseDir "package.json"
    if (-not (Test-Path $pkgJson)) {
        $pkg = '{ "name": "savejeong-publisher", "private": true, "version": "1.0.0" }'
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

Write-Host "[5/9] Preparing state.json ..." -ForegroundColor Cyan
$statePath = Join-Path $baseDir "state.json"
if (-not (Test-Path $statePath)) {
    $stateInit = '{ "blogId": "savejeong", "lastPublishedAt": null, "published": [] }'
    [System.IO.File]::WriteAllText($statePath, $stateInit, $utf8NoBom)
    Write-Host "  state.json created (empty publish history)"
} else {
    Write-Host "  state.json kept (existing publish history preserved - duplicate guard)"
}

Write-Host "[6/9] Validating script + queue (node --check / --selftest / --plan)..." -ForegroundColor Cyan
$mjs = Join-Path $baseDir "publish_savejeong.mjs"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$checkOut = (& $nodeExe --check $mjs 2>&1 | Out-String)
$checkCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($checkCode -ne 0) {
    Write-Host $checkOut
    throw "publish_savejeong.mjs syntax check (node --check) failed."
}
Write-Host "  node --check OK"

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$selfOut = (& $nodeExe $mjs --selftest 2>&1 | Out-String)
$selfCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host ("  " + ($selfOut.Trim() -split "`r?`n" | Select-Object -Last 2 | Out-String).Trim())
if ($selfCode -ne 0) { throw "queue selftest failed (see message above)." }

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$planOut = (& $nodeExe $mjs --plan 2>&1 | Out-String)
$planCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host ("  --plan exit=" + $planCode + " : " + (($planOut.Trim() -split "`r?`n") -join " "))
if ($planCode -ne 0) { throw "publish_savejeong.mjs --plan failed." }

Write-Host "[7/9] Registering Task Scheduler: $taskName (daily 09:00, 1 trigger) ..." -ForegroundColor Cyan
$runPs1 = Join-Path $baseDir "run_savejeong.ps1"
$argLine = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runPs1 + '"'
$registered = $false
try {
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argLine
    $trigger = New-ScheduledTaskTrigger -Daily -At "09:00"
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "savejeong blog auto publish daily 09:00 (independent Playwright profile C:\savejeong-profile; waits for clip lock; never touches clip/myungli tasks)" | Out-Null
    $registered = $true
} catch {
    Write-Host ("  Register-ScheduledTask failed (" + $_.Exception.Message + ") - trying schtasks.exe fallback...") -ForegroundColor Yellow
}
if (-not $registered) {
    # No-spaces path (C:\savejeong-publisher\run_savejeong.ps1) so no inner quotes are needed in the /TR string.
    $tr = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + $runPs1
    & schtasks.exe /Create /TN $taskName /TR $tr /SC DAILY /ST 09:00 /F | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw ("Could not register Task Scheduler task '" + $taskName + "'. Run this installer from an Administrator PowerShell window and retry.")
    }
}
$taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($null -eq $taskObj) { throw ("Task Scheduler task '" + $taskName + "' was not registered.") }
$triggerCount = @($taskObj.Triggers).Count
$taskInfo = Get-ScheduledTaskInfo -TaskName $taskName
Write-Host ("  Task registered: " + $taskName + " | triggers: " + $triggerCount + " (daily 09:00) | next run: " + $taskInfo.NextRunTime) -ForegroundColor Green

Write-Host "[7b] Checking existing clip / myungli tasks (READ-ONLY - never modified)..." -ForegroundColor Cyan
$watch = @("NaverClipAutoUpload", "MyungliAutoPublish", "MyungliShoppingAuto")
foreach ($tn in $watch) {
    $t = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
    if ($null -eq $t) { Write-Host ("  " + $tn + ": not found (skipped)") -ForegroundColor Gray; continue }
    $times = @()
    foreach ($tr in @($t.Triggers)) {
        try { if ($tr.StartBoundary) { $times += ([string]$tr.StartBoundary) } } catch {}
    }
    $hit12 = $false
    foreach ($tb in $times) { if ($tb -match "T09:00") { $hit12 = $true } }
    if ($hit12) {
        Write-Host ("  INFO: " + $tn + " also runs at 09:00 (safe: wrapper waits up to 120s for clip lock + uses separate C:\savejeong-profile): " + ($times -join ", ")) -ForegroundColor Yellow
    } else {
        Write-Host ("  " + $tn + ": untouched | triggers: " + ($times -join ", ")) -ForegroundColor Gray
    }
}

# Final validation of files
$allOk = $true
$required = @(
    (Join-Path $baseDir "publish_savejeong.mjs"),
    (Join-Path $baseDir "run_savejeong.ps1"),
    (Join-Path $baseDir "queue.json"),
    (Join-Path $baseDir "state.json"),
    (Join-Path $baseDir "node_modules\playwright-core\package.json")
)
foreach ($f in $required) {
    if (-not (Test-Path $f)) { Write-Host ("  MISSING: " + $f) -ForegroundColor Red; $allOk = $false }
}
foreach ($p in @($queue.posts)) {
    $dirRel = ([string]$p.dir).Replace("\", "/").Trim("/")
    $dirRel = $dirRel -replace "/+", "/"
    if (-not $dirRel.StartsWith("posts/")) { $dirRel = "posts/" + $dirRel }
    $dirAbs = Join-Path $baseDir ($dirRel.Replace("/", "\"))
    $pj = Join-Path $dirAbs "post.json"
    if (-not (Test-Path $pj)) { Write-Host ("  MISSING: " + $pj) -ForegroundColor Red; $allOk = $false }
    foreach ($img in @($p.images)) {
        $ip = Join-Path $dirAbs ([string]$img)
        if (-not (Test-Path $ip)) {
            Write-Host ("  MISSING: " + $ip) -ForegroundColor Red
            $allOk = $false
        } elseif ((Get-Item $ip).Length -lt 1000) {
            Write-Host ("  EMPTY: " + $ip) -ForegroundColor Red
            $allOk = $false
        }
    }
}
if (-not $allOk) { throw "Validation failed: see the MISSING items above." }

$firstPost = @($queue.posts)[0]
Write-Host ""
Write-Host ("ALL READY (install) - savejeong independent publisher installed at " + $baseDir) -ForegroundColor Green
Write-Host ("  Queue: " + $postCount + " posts | first: " + $firstPost.id + " publishAfter=" + $firstPost.publishAfter)
Write-Host ("  State: " + $statePath + " | Profile: " + $profileDir + " (savejeong only; clip/myungli profiles untouched)")
Write-Host ("  Schedule: " + $taskName + " daily 09:00 | Log: " + (Join-Path $logsDir "savejeong_run.log"))
Write-Host ""

if ($SkipPostInstall) {
    Write-Host "SkipPostInstall set: login check and first publish were NOT run." -ForegroundColor Yellow
    exit 0
}

Write-Host "[8/9] Checking Naver login now (if logged out, a visible Chrome window opens on the Naver login/QR page; log in as savejeong within 180s)..." -ForegroundColor Cyan
$loginExit = 99
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runPs1 -CheckLogin
    $loginExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
} catch {
    Write-Host ("  check-login wrapper error: " + $_.Exception.Message) -ForegroundColor Red
    $loginExit = 1
}
Write-Host ""
if ($loginExit -ne 0) {
    if ($loginExit -eq 4) {
        Write-Host "LOGIN STEP STOPPED: savejeong Chrome profile is already open (PROFILE_BUSY). Close that Chrome window, then run:" -ForegroundColor Yellow
    } elseif ($loginExit -eq 3) {
        Write-Host "LOGIN STEP STOPPED: the profile is logged in with another account (not savejeong). Log out and log in as savejeong, then run:" -ForegroundColor Yellow
    } else {
        Write-Host ("LOGIN NOT CONFIRMED (exit " + $loginExit + "). See C:\savejeong-publisher\logs\ for the error screenshot. After logging in, run:") -ForegroundColor Yellow
    }
    Write-Host ('  powershell -ExecutionPolicy Bypass -File "' + $runPs1 + '" -PublishNow') -ForegroundColor Yellow
    Write-Host "Install + schedule are DONE; today's post was NOT published yet." -ForegroundColor Yellow
    exit 2
}
Write-Host "LOGIN OK: logged in as savejeong." -ForegroundColor Green
Write-Host ""

Write-Host "[9/9] Publishing today's A1 post now (duplicate guard: skipped automatically if already published today)..." -ForegroundColor Cyan
$pubExit = 99
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runPs1 -PublishNow
    $pubExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
} catch {
    Write-Host ("  publish-now wrapper error: " + $_.Exception.Message) -ForegroundColor Red
    $pubExit = 1
}
Write-Host ""
if ($pubExit -eq 0) {
    Write-Host "ALL DONE - savejeong auto publisher is LIVE." -ForegroundColor Green
    Write-Host ("  Next auto run: " + $taskName + " daily 09:00 | log: " + (Join-Path $logsDir "savejeong_run.log"))
    exit 0
} elseif ($pubExit -eq 4) {
    Write-Host "PUBLISH STEP STOPPED: PROFILE_BUSY (close the open savejeong Chrome window and re-run -PublishNow)." -ForegroundColor Yellow
    exit 4
} else {
    Write-Host ("PUBLISH FAILED (exit " + $pubExit + "). Check C:\savejeong-publisher\logs\last-run.json, savejeong_events.log and the error screenshot.") -ForegroundColor Red
    exit 1
}
