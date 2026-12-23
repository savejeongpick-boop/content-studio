# setup_tistory.ps1 - One-click installer for the independent Tistory (dodoapple0331.tistory.com) Playwright auto-publisher.
#   - Install folder : C:\tistory-publisher  (publish_tistory.mjs, run_tistory.ps1, queue.json, state.json, posts\, logs\)
#   - Browser profile: C:\tistory-profile    (used ONLY for Tistory; NEVER touches C:\savejeong-profile, C:\myungli-profile or C:\naver-publisher)
#   - Session cookies: C:\tistory-publisher\session-cookies.json  (TSSESSION is a session cookie, so it is saved to / restored from this local file; never uploaded)
#   - Registers Windows Task Scheduler "TistoryAutoPublish" with TWO daily triggers: 09:30 and 14:30
#     (5-hour gap; publisher enforces minGapHours 4.5 / hard gap 4h / dailyLimit 2 by itself)
#     Does NOT modify SavejeongBlogAuto / MyungliAutoPublish / MyungliShoppingAuto / NaverClipAutoUpload (read-only check only)
#   - After install: checks Tistory (Kakao) login (opens a visible Chrome window if the session is gone, waits up to 180s),
#     runs a dry-run DOM probe (never publishes), then runs the scheduled check (publishes today's slot only if its publishAfter has arrived)
#   - Safe to re-run: existing state.json, session-cookies.json and C:\tistory-profile are preserved. queue.json is backed up to queue.json.bak first.
# Pure ASCII only (Windows PowerShell 5.1 safe). Run from an Administrator PowerShell window.
# Optional switches: -SkipPostInstall (install + schedule only, do not check login / dry-run / publish), -Ref <branch>, -PackBase <url>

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

$packBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/" + $Ref + "/tistory-auto-pack"
if ($PackBase -ne "") { $packBase = $PackBase.TrimEnd("/") }

$baseDir = "C:\tistory-publisher"
$logsDir = Join-Path $baseDir "logs"
$postsDir = Join-Path $baseDir "posts"
$profileDir = "C:\tistory-profile"
$taskName = "TistoryAutoPublish"
$taskStart1 = "09:30"
$taskStart2 = "14:30"
$blogHost = "dodoapple0331.tistory.com"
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

Write-Host "[2/9] Downloading script pack (publisher + wrapper + queue + posts)..." -ForegroundColor Cyan
$queuePath = Join-Path $baseDir "queue.json"
if (Test-Path $queuePath) { Copy-Item -Path $queuePath -Destination ($queuePath + ".bak") -Force }
Download-PackFile -RelPath "publish_tistory.mjs" -DestPath (Join-Path $baseDir "publish_tistory.mjs")
Download-PackFile -RelPath "run_tistory.ps1" -DestPath (Join-Path $baseDir "run_tistory.ps1")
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
    $postFile = "post.json"
    if ($p.PSObject.Properties.Name -contains "postFile" -and $p.postFile) { $postFile = [string]$p.postFile }
    Download-PackFile -RelPath ($dirRel + "/" + $postFile) -DestPath (Join-Path $dirAbs $postFile)
    if ($p.PSObject.Properties.Name -contains "images" -and $null -ne $p.images) {
        foreach ($img in @($p.images)) {
            $imgName = [string]$img
            if ($imgName -ne "") {
                Download-PackFile -RelPath ($dirRel + "/" + $imgName) -DestPath (Join-Path $dirAbs $imgName)
            }
        }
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
        $pkg = '{ "name": "tistory-publisher", "private": true, "version": "1.0.0" }'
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
    $stateInit = '{ "blogHost": "dodoapple0331.tistory.com", "lastPublishedAt": null, "published": [] }'
    [System.IO.File]::WriteAllText($statePath, $stateInit, $utf8NoBom)
    Write-Host "  state.json created (empty publish history)"
} else {
    Write-Host "  state.json kept (existing publish history preserved - duplicate guard)"
}
$sessionPath = Join-Path $baseDir "session-cookies.json"
if (Test-Path $sessionPath) { Write-Host "  session-cookies.json kept (Tistory login session)" } else { Write-Host "  session-cookies.json will be created when you log in (step 9)" }

Write-Host "[6/9] Validating script + queue (node --check / --selftest / --plan)..." -ForegroundColor Cyan
$mjs = Join-Path $baseDir "publish_tistory.mjs"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$checkOut = (& $nodeExe --check $mjs 2>&1 | Out-String)
$checkCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($checkCode -ne 0) {
    Write-Host $checkOut
    throw "publish_tistory.mjs syntax check (node --check) failed."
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
if ($planCode -ne 0) { throw "publish_tistory.mjs --plan failed." }

Write-Host ("[7/9] Registering Task Scheduler: " + $taskName + " (daily " + $taskStart1 + " and " + $taskStart2 + ", 2 triggers) ...") -ForegroundColor Cyan
$runPs1 = Join-Path $baseDir "run_tistory.ps1"

function Register-TistoryTaskXml {
    param([string]$TaskName, [string]$RunPs1Path, [string]$Start1, [string]$Start2)
    $today = (Get-Date).ToString("yyyy-MM-dd")
    $xmlPath = Join-Path $env:TEMP ("tistory_task_" + (Get-Date).ToString("yyyyMMddHHmmss") + ".xml")
    $tr = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File " + $RunPs1Path
    $xml = '<?xml version="1.0" encoding="UTF-16"?>' + "`r`n" +
'<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">' + "`r`n" +
'  <RegistrationInfo><Description>Tistory (dodoapple0331.tistory.com) auto publish daily ' + $Start1 + ' &amp; ' + $Start2 + ' (independent Playwright profile C:\tistory-profile; min gap 4.5h)</Description></RegistrationInfo>' + "`r`n" +
'  <Triggers>' + "`r`n" +
'    <CalendarTrigger><StartBoundary>' + $today + 'T' + $Start1 + ':00</StartBoundary><Enabled>true</Enabled><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>' + "`r`n" +
'    <CalendarTrigger><StartBoundary>' + $today + 'T' + $Start2 + ':00</StartBoundary><Enabled>true</Enabled><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>' + "`r`n" +
'  </Triggers>' + "`r`n" +
'  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>' + "`r`n" +
'  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><StartWhenAvailable>true</StartWhenAvailable><RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable><IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings><AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled><Hidden>false</Hidden><RunOnlyIfIdle>false</RunOnlyIfIdle><WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT1H</ExecutionTimeLimit><Priority>7</Priority><RestartOnFailure><Interval>PT5M</Interval><Count>2</Count></RestartOnFailure></Settings>' + "`r`n" +
'  <Actions Context="Author"><Exec><Command>powershell.exe</Command><Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ' + $RunPs1Path + '</Arguments></Exec></Actions>' + "`r`n" +
'</Task>'
    [System.IO.File]::WriteAllText($xmlPath, $xml, [System.Text.Encoding]::Unicode)
    & schtasks.exe /Create /TN $TaskName /XML $xmlPath /F | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw ("Could not register Task Scheduler task '" + $TaskName + "' from XML. Run this installer from an Administrator PowerShell window and retry.")
    }
    try { Remove-Item -Path $xmlPath -Force -ErrorAction SilentlyContinue } catch {}
}

$registered = $false
try {
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runPs1 + '"')
    $trigger1 = New-ScheduledTaskTrigger -Daily -At $taskStart1
    $trigger2 = New-ScheduledTaskTrigger -Daily -At $taskStart2
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($trigger1, $trigger2) -Settings $settings -Description "Tistory (dodoapple0331.tistory.com) auto publish daily 09:30 & 14:30 (independent Playwright profile C:\tistory-profile; min gap 4.5h)" | Out-Null
    $registered = $true
} catch {
    Write-Host ("  Register-ScheduledTask failed (" + $_.Exception.Message + ") - trying schtasks.exe XML fallback...") -ForegroundColor Yellow
}
$taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
$trigCnt = 0
if ($null -ne $taskObj) { $trigCnt = @($taskObj.Triggers).Count }
if ((-not $registered) -or ($trigCnt -lt 2)) {
    if ($null -ne $taskObj) {
        try { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false } catch {}
    }
    Register-TistoryTaskXml -TaskName $taskName -RunPs1Path $runPs1 -Start1 $taskStart1 -Start2 $taskStart2
    $taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
}
if ($null -eq $taskObj) { throw ("Task Scheduler task '" + $taskName + "' was not registered.") }
$triggerCount = @($taskObj.Triggers).Count
$times = @()
foreach ($tr in @($taskObj.Triggers)) {
    try { if ($tr.StartBoundary) { $times += ([string]$tr.StartBoundary) } } catch {}
}
$taskInfo = Get-ScheduledTaskInfo -TaskName $taskName
Write-Host ("  Task registered: " + $taskName + " | triggers: " + $triggerCount + " (" + ($times -join ", ") + ") | next run: " + $taskInfo.NextRunTime) -ForegroundColor Green
if ($triggerCount -ne 2) {
    Write-Host ("  WARNING: expected 2 triggers (09:30, 14:30) but found " + $triggerCount + ". Check Task Scheduler.") -ForegroundColor Yellow
}

Write-Host "[7b] Checking existing auto tasks (READ-ONLY - never modified)..." -ForegroundColor Cyan
$watch = @("NaverClipAutoUpload", "SavejeongBlogAuto", "MyungliAutoPublish", "MyungliShoppingAuto")
foreach ($tn in $watch) {
    $t = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
    if ($null -eq $t) { Write-Host ("  " + $tn + ": not found (skipped)") -ForegroundColor Gray; continue }
    $tt = @()
    foreach ($tr in @($t.Triggers)) {
        try { if ($tr.StartBoundary) { $tt += ([string]$tr.StartBoundary) } } catch {}
    }
    Write-Host ("  " + $tn + ": untouched | state=" + [string]$t.State + " | triggers: " + ($tt -join ", ")) -ForegroundColor Gray
}

# Final validation of files
$allOk = $true
$required = @(
    (Join-Path $baseDir "publish_tistory.mjs"),
    (Join-Path $baseDir "run_tistory.ps1"),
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
    $postFile = "post.json"
    if ($p.PSObject.Properties.Name -contains "postFile" -and $p.postFile) { $postFile = [string]$p.postFile }
    $pj = Join-Path $dirAbs $postFile
    if (-not (Test-Path $pj)) { Write-Host ("  MISSING: " + $pj) -ForegroundColor Red; $allOk = $false }
    if ($p.PSObject.Properties.Name -contains "images" -and $null -ne $p.images) {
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
}
if (-not $allOk) { throw "Validation failed: see the MISSING items above." }

$firstPost = @($queue.posts)[0]
Write-Host ""
Write-Host ("ALL READY (install) - Tistory independent publisher installed at " + $baseDir) -ForegroundColor Green
Write-Host ("  Queue: " + $postCount + " posts | first: " + $firstPost.id + " publishAfter=" + $firstPost.publishAfter)
Write-Host ("  State: " + $statePath + " | Profile: " + $profileDir + " (Tistory only; naver/clip profiles untouched)")
Write-Host ("  Schedule: " + $taskName + " daily " + $taskStart1 + " and " + $taskStart2 + " | Log: " + (Join-Path $logsDir "tistory_run.log"))
Write-Host ""

if ($SkipPostInstall) {
    Write-Host "SkipPostInstall set: login check, dry-run and first publish check were NOT run." -ForegroundColor Yellow
    exit 0
}

Write-Host "[8/9] Checking Tistory login now (if logged out, a visible Chrome window opens on the Tistory login page; log in with Kakao within 180s)..." -ForegroundColor Cyan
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
        Write-Host "LOGIN STEP STOPPED: Tistory Chrome profile is already open (PROFILE_BUSY). Close that Chrome window, then run:" -ForegroundColor Yellow
    } elseif ($loginExit -eq 3) {
        Write-Host "LOGIN STEP STOPPED: the profile is logged in with another Tistory blog account. Log out and log in with dodoapple0331, then run:" -ForegroundColor Yellow
    } else {
        Write-Host ("LOGIN NOT CONFIRMED (exit " + $loginExit + "). See C:\tistory-publisher\logs\ for the error screenshot. After logging in, run:") -ForegroundColor Yellow
    }
    Write-Host ('  powershell -ExecutionPolicy Bypass -File "' + $runPs1 + '" -CheckLogin') -ForegroundColor Yellow
    Write-Host "Install + schedule are DONE; nothing was published yet." -ForegroundColor Yellow
    exit 2
}
Write-Host "LOGIN OK: Tistory session saved (C:\tistory-publisher\session-cookies.json). Next runs reuse it automatically." -ForegroundColor Green
Write-Host ""

Write-Host "[9/9] Dry-run DOM probe (no publish) ..." -ForegroundColor Cyan
$dryExit = 99
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runPs1 -DryRun
    $dryExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
} catch {
    Write-Host ("  dry-run wrapper error: " + $_.Exception.Message) -ForegroundColor Red
    $dryExit = 1
}
Write-Host ""
if ($dryExit -ne 0) {
    Write-Host ("DRY-RUN FAILED (exit " + $dryExit + "). Nothing was published. Install + schedule are DONE; check C:\tistory-publisher\logs\ (dom-* folder, diag-*.json, error-*.png).") -ForegroundColor Yellow
    Write-Host ("You can retry later with: powershell -ExecutionPolicy Bypass -File """ + $runPs1 + """ -DryRun") -ForegroundColor Yellow
    exit 1
}
Write-Host "DRY-RUN OK: editor selectors verified (title / mode / category / tags / complete)." -ForegroundColor Green
Write-Host ""

Write-Host "[9b] Running the scheduled check now (publishes only a post whose publishAfter time has arrived)..." -ForegroundColor Cyan
$runExit = 99
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runPs1
    $runExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
} catch {
    Write-Host ("  first run wrapper error: " + $_.Exception.Message) -ForegroundColor Red
    $runExit = 1
}
Write-Host ""
if ($runExit -eq 0) {
    Write-Host "ALL DONE - Tistory auto publisher is LIVE." -ForegroundColor Green
    Write-Host ("  Schedule: " + $taskName + " daily " + $taskStart1 + " and " + $taskStart2 + " | log: " + (Join-Path $logsDir "tistory_run.log"))
    Write-Host "  First run: you logged in with Kakao once; the session is saved locally and reused automatically."
    Write-Host "  If nothing was published just now, the next scheduled time (09:30 / 14:30) will publish automatically."
    exit 0
} elseif ($runExit -eq 4) {
    Write-Host "RUN STOPPED: PROFILE_BUSY (close the open Tistory Chrome window and run the wrapper again)." -ForegroundColor Yellow
    exit 4
} elseif ($runExit -eq 2) {
    Write-Host "RUN STOPPED: LOGIN_REQUIRED (run the wrapper with -CheckLogin and log in with Kakao within 180s)." -ForegroundColor Yellow
    exit 2
} else {
    Write-Host ("RUN FAILED (exit " + $runExit + "). Check C:\tistory-publisher\logs\last-run.json, tistory_events.log and the error screenshot.") -ForegroundColor Yellow
    Write-Host "  Install + schedule are DONE; the scheduled task will retry at the next trigger." -ForegroundColor Yellow
    exit 1
}
