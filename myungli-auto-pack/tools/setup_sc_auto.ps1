# setup_sc_auto.ps1 - One-click installer for the myungli Shopping Connect queue auto-publisher.
#   - Install folder : C:\myungli-publisher\tools (sc_queue.json, publish_sc_queue.mjs, sync_sc_new_links.mjs)
#   - State          : C:\myungli-publisher\sc_state.json (seeded with #1 ALREADY PUBLISHED; existing state is never overwritten)
#   - Browser profile: C:\myungli-profile (myungli ONLY - same profile as publish_myungli.mjs / publish_sc1_final.mjs)
#   - Registers Windows Task Scheduler "MyungliShoppingAuto" DAILY 18:00 -> node publish_sc_queue.mjs --publish (1 post per run)
#   - Runs node --check + --selftest + --plan before finishing
#   - Safe to re-run: existing sc_state.json / state.json / C:\myungli-profile are preserved.
#   - Optional: -TrimInfoTask trims the MyungliAutoPublish task to a single daily 10:00 trigger (recommended,
#     because MyungliAutoPublish currently also has an 18:00 trigger and both tasks share C:\myungli-profile).
# Pure ASCII only (Windows PowerShell 5.1 safe). Run from an elevated (Administrator) PowerShell window.

param(
    [string]$Ref = "main",
    [string]$PackBase = "",
    [switch]$TrimInfoTask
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

$repoBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/" + $Ref + "/myungli-auto-pack/tools"
if ($PackBase -ne "") { $repoBase = $PackBase.TrimEnd("/") }

$baseDir = "C:\myungli-publisher"
$toolsDir = Join-Path $baseDir "tools"
$logsDir = Join-Path $baseDir "logs"
$profileDir = "C:\myungli-profile"
$taskName = "MyungliShoppingAuto"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[1/7] Creating folders (existing files and browser profile are preserved)..." -ForegroundColor Cyan
foreach ($d in @($baseDir, $toolsDir, $logsDir, $profileDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
}
Write-Host ("  OK: " + $toolsDir + " , " + $profileDir + " (profile kept as-is)")

function Download-PackFile {
    param([string]$RelPath, [string]$DestPath)
    $url = $repoBase + "/" + $RelPath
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

Write-Host "[2/7] Downloading shopping-connect queue pack (3 files)..." -ForegroundColor Cyan
$queuePath = Join-Path $toolsDir "sc_queue.json"
$scriptPath = Join-Path $toolsDir "publish_sc_queue.mjs"
$syncPath = Join-Path $toolsDir "sync_sc_new_links.mjs"
if (Test-Path $queuePath) { Copy-Item -Path $queuePath -Destination ($queuePath + ".bak") -Force }
Download-PackFile -RelPath "sc_queue.json" -DestPath $queuePath
Download-PackFile -RelPath "publish_sc_queue.mjs" -DestPath $scriptPath
Download-PackFile -RelPath "sync_sc_new_links.mjs" -DestPath $syncPath

Write-Host "[3/7] Checking Node.js / Google Chrome / playwright-core..." -ForegroundColor Cyan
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
    Write-Host "  WARNING: Google Chrome not found. The publisher will try Microsoft Edge instead." -ForegroundColor Yellow
}

$pwPath = Join-Path $baseDir "node_modules\playwright-core\package.json"
if (Test-Path $pwPath) {
    Write-Host "  playwright-core already installed in $baseDir (kept)"
} else {
    $npmCmdObj = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($null -eq $npmCmdObj) { $npmCmdObj = Get-Command npm -ErrorAction SilentlyContinue }
    if ($null -eq $npmCmdObj) { throw "npm not found in PATH. Reinstall Node.js 18 LTS (npm is included) and re-run." }
    $npmExe = $npmCmdObj.Source
    $pkgJson = Join-Path $baseDir "package.json"
    if (-not (Test-Path $pkgJson)) {
        $pkg = '{ "name": "myungli-publisher", "private": true, "version": "1.0.0" }'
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
    Write-Host "  playwright-core installed" -ForegroundColor Green
}

Write-Host "[4/7] Seeding sc_state.json (#1 already published) and state.json..." -ForegroundColor Cyan
$scStatePath = Join-Path $baseDir "sc_state.json"
if (-not (Test-Path $scStatePath)) {
    $seed = @'
{
  "blogId": "myungli",
  "lastPublishedAt": "2026-12-22T00:18:23+09:00",
  "published": [
    {
      "id": "sc6-01-food-waste",
      "title": "",
      "url": "https://blog.naver.com/myungli/224525805169",
      "logNo": "224525805169",
      "publishedAt": "2026-12-22T00:18:23+09:00",
      "via": "publish_sc1_final"
    }
  ]
}
'@
    [System.IO.File]::WriteAllText($scStatePath, $seed, $utf8NoBom)
    Write-Host "  sc_state.json created: sc6-01-food-waste (logNo 224525805169) marked ALREADY PUBLISHED -> never re-posted"
} else {
    Write-Host "  sc_state.json kept (existing publish history preserved)"
}
$infoStatePath = Join-Path $baseDir "state.json"
if (-not (Test-Path $infoStatePath)) {
    $infoSeed = '{ "blogId": "myungli", "lastPublishedAt": null, "published": [] }'
    [System.IO.File]::WriteAllText($infoStatePath, $infoSeed, $utf8NoBom)
    Write-Host "  state.json created (info-post publish history was missing)"
} else {
    Write-Host "  state.json kept (10:00 info-post history, used only for the 6h gap check)"
}

Write-Host "[5/7] Validating scripts + queue (node --check / --selftest / --plan)..." -ForegroundColor Cyan
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$null = (& $nodeExe --check $scriptPath 2>&1 | Out-String)
$c1 = $LASTEXITCODE
$null = (& $nodeExe --check $syncPath 2>&1 | Out-String)
$c2 = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($c1 -ne 0) { throw "publish_sc_queue.mjs syntax check (node --check) failed." }
if ($c2 -ne 0) { throw "sync_sc_new_links.mjs syntax check (node --check) failed." }
Write-Host "  node --check OK (publish_sc_queue.mjs, sync_sc_new_links.mjs)"

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$selfOut = (& $nodeExe $scriptPath --selftest 2>&1 | Out-String)
$selfCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host ("  " + $selfOut.Trim())
if ($selfCode -ne 0) { throw "sc_queue selftest failed (see message above)." }

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$planOut = (& $nodeExe $scriptPath --plan 2>&1 | Out-String)
$planCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host $planOut.Trim()
if ($planCode -ne 0) { throw "sc_queue --plan failed (see message above)." }

Write-Host "[6/7] Registering Task Scheduler: $taskName (daily 18:00)..." -ForegroundColor Cyan
$argLine = '"' + $scriptPath + '" --publish'
$registered = $false
try {
    $action = New-ScheduledTaskAction -Execute $nodeExe -Argument $argLine -WorkingDirectory $baseDir
    $trigger = New-ScheduledTaskTrigger -Daily -At "18:00"
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "myungli shopping-connect queue auto publish daily 18:00 (1 post per run, minGap 6h)" | Out-Null
    $registered = $true
} catch {
    Write-Host ("  Register-ScheduledTask failed (" + $_.Exception.Message + ") - trying schtasks.exe fallback...") -ForegroundColor Yellow
}
if (-not $registered) {
    $tr = '"' + $nodeExe + '" "' + $scriptPath + '" --publish'
    & schtasks.exe /Create /TN $taskName /TR $tr /SC DAILY /ST 18:00 /F | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw ("Could not register Task Scheduler task '" + $taskName + "'. Run this installer from an Administrator PowerShell window and retry.")
    }
}
$taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($null -eq $taskObj) { throw ("Task Scheduler task '" + $taskName + "' was not registered.") }
$triggerCount = @($taskObj.Triggers).Count
if ($triggerCount -lt 1) { throw ("Task '" + $taskName + "' has no trigger.") }
$taskInfo = Get-ScheduledTaskInfo -TaskName $taskName
Write-Host ("  Task registered: " + $taskName + " | triggers: " + $triggerCount + " (daily 18:00) | next run: " + $taskInfo.NextRunTime) -ForegroundColor Green

Write-Host "[7/7] Checking the existing MyungliAutoPublish task (same Chrome profile)..." -ForegroundColor Cyan
$infoTask = Get-ScheduledTask -TaskName "MyungliAutoPublish" -ErrorAction SilentlyContinue
if ($null -eq $infoTask) {
    Write-Host "  MyungliAutoPublish task not found (skipped)."
} else {
    $has1800 = $false
    foreach ($t in @($infoTask.Triggers)) {
        try {
            $sb = [string]$t.StartBoundary
            if ($sb -match "T18:00") { $has1800 = $true }
        } catch {}
    }
    if ($TrimInfoTask) {
        Set-ScheduledTask -TaskName "MyungliAutoPublish" -Trigger (New-ScheduledTaskTrigger -Daily -At "10:00") | Out-Null
        Write-Host "  MyungliAutoPublish trigger trimmed to daily 10:00 ONLY (info posts 10:00, shopping posts 18:00)." -ForegroundColor Yellow
    } elseif ($has1800) {
        Write-Host "  WARNING: MyungliAutoPublish still has an 18:00 trigger." -ForegroundColor Yellow
        Write-Host "           Both tasks share C:\\myungli-profile, so at 18:00 they can collide (PROFILE_BUSY)." -ForegroundColor Yellow
        Write-Host "           Recommended fix (info stays 10:00, shopping stays 18:00):" -ForegroundColor Yellow
        Write-Host "             powershell -ExecutionPolicy Bypass -File <this script> -TrimInfoTask" -ForegroundColor Yellow
        Write-Host "           or in PowerShell:" -ForegroundColor Yellow
        Write-Host "             Set-ScheduledTask -TaskName MyungliAutoPublish -Trigger (New-ScheduledTaskTrigger -Daily -At 10:00)" -ForegroundColor Yellow
        Write-Host "  INFO: the shopping engine also refuses to publish within 6h of ANY recent publish (sc_state.json + state.json)." -ForegroundColor Yellow
    } else {
        Write-Host "  MyungliAutoPublish has no 18:00 trigger - no collision expected." -ForegroundColor Green
    }
}

$allOk = $true
foreach ($f in @($queuePath, $scriptPath, $syncPath, $scStatePath, $pwPath)) {
    if (-not (Test-Path $f)) { Write-Host ("  MISSING: " + $f) -ForegroundColor Red; $allOk = $false }
}
if (-not $allOk) { throw "Validation failed: see the MISSING items above." }

Write-Host ""
Write-Host ("ALL READY - MyungliShoppingAuto installed at " + $toolsDir) -ForegroundColor Green
Write-Host ("  Queue: 6 posts (#1 published 2026-12-22 00:18 KST -> skipped; #2..#6 at 18:00 on 12-22..12-26)")
Write-Host ("  State: " + $scStatePath + " (seeded) | profile: " + $profileDir + " (kept untouched)")
Write-Host ("  Log  : " + (Join-Path $logsDir "sc_queue.log"))
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1) Close any open myungli Chrome window before 18:00 (the profile C:\myungli-profile must be free)."
Write-Host "  2) Optional dry-run of the next post (fills the editor, stops BEFORE publish):"
Write-Host ("     node """ + $scriptPath + """")
Write-Host "  3) Optional manual publish of one specific post right now (bypasses schedule, keeps 6h gap):"
Write-Host ("     node """ + $scriptPath + """ --id sc6-02-coffee-machine --publish --force")
Write-Host "  4) Daily 18:00 auto publish is registered (Task Scheduler name: MyungliShoppingAuto)."
Write-Host "  5) When you add NEW brand-connect links later:"
Write-Host ("     node """ + $syncPath + """")
Write-Host ("     (reads brandconnect_links.json -> C:\myungli-publisher\sc_new_links.json, NEW links only, pending_draft)")
