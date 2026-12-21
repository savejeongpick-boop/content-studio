# setup_myungli.ps1 - One-click installer for the independent myungli Playwright auto-publisher.
#   - Install folder : C:\myungli-publisher  (publish_myungli.mjs, run_myungli.ps1, queue.json, state.json, posts\, logs\)
#   - Browser profile: C:\myungli-profile    (used ONLY for myungli; never touches the savejeong / ego lite profile)
#   - Uses system Google Chrome via Playwright channel 'chrome' (no 300MB browser download; Edge fallback if Chrome missing)
#   - Registers Windows Task Scheduler "MyungliAutoPublish" with TWO daily triggers: 10:00 and 18:00 (8h apart)
#   - Safe to re-run: existing state.json is preserved, and C:\myungli-profile (myungli login) is never touched or deleted
# Pure ASCII only (Windows PowerShell 5.1 safe). Run from an Administrator PowerShell window.

trap {
    Write-Host ""
    Write-Host ("INSTALL FAILED: " + $_.Exception.Message) -ForegroundColor Red
    Write-Host "Fix the problem above and run the installer again." -ForegroundColor Yellow
    exit 1
}

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$packBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/myungli-auto-pack"
$baseDir = "C:\myungli-publisher"
$logsDir = Join-Path $baseDir "logs"
$postsDir = Join-Path $baseDir "posts"
$profileDir = "C:\myungli-profile"
$taskName = "MyungliAutoPublish"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[1/6] Creating folders (existing files and browser profile are preserved)..." -ForegroundColor Cyan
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

Write-Host "[2/6] Downloading script pack (queue + posts + scripts)..." -ForegroundColor Cyan
Download-PackFile -RelPath "publish_myungli.mjs" -DestPath (Join-Path $baseDir "publish_myungli.mjs")
Download-PackFile -RelPath "run_myungli.ps1" -DestPath (Join-Path $baseDir "run_myungli.ps1")
Download-PackFile -RelPath "queue.json" -DestPath (Join-Path $baseDir "queue.json")

$queuePath = Join-Path $baseDir "queue.json"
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

Write-Host "[3/6] Checking Node.js / npm / Google Chrome..." -ForegroundColor Cyan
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

Write-Host "[4/6] Installing playwright-core into $baseDir ..." -ForegroundColor Cyan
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
$pwPath = Join-Path $baseDir "node_modules\playwright-core\package.json"
if (-not (Test-Path $pwPath)) { throw "playwright-core was not installed (node_modules\playwright-core missing)." }
$pwVer = ""
try { $pwVer = ([string](([System.IO.File]::ReadAllText($pwPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).version)) } catch {}
Write-Host ("  playwright-core " + $pwVer + " installed") -ForegroundColor Green

$statePath = Join-Path $baseDir "state.json"
if (-not (Test-Path $statePath)) {
    $stateInit = '{ "blogId": "myungli", "lastPublishedAt": null, "published": [] }'
    [System.IO.File]::WriteAllText($statePath, $stateInit, $utf8NoBom)
    Write-Host "  state.json created (empty publish history)"
} else {
    Write-Host "  state.json kept (existing publish history preserved)"
}

Write-Host "[5/6] Validating scripts and queue..." -ForegroundColor Cyan
$mjs = Join-Path $baseDir "publish_myungli.mjs"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$checkOut = (& $nodeExe --check $mjs 2>&1 | Out-String)
$checkCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($checkCode -ne 0) {
    Write-Host $checkOut
    throw "publish_myungli.mjs syntax check (node --check) failed."
}
Write-Host "  node --check OK"

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$selfOut = (& $nodeExe $mjs --selftest 2>&1 | Out-String)
$selfCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref
Write-Host ("  " + $selfOut.Trim())
if ($selfCode -ne 0) { throw "queue selftest failed (see message above)." }

Write-Host "[6/6] Registering Task Scheduler: $taskName (daily 10:00 AND 18:00)..." -ForegroundColor Cyan
$runPs1 = Join-Path $baseDir "run_myungli.ps1"
$argLine = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runPs1 + '"'
try {
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argLine
    $triggerMorning = New-ScheduledTaskTrigger -Daily -At "10:00"
    $triggerEvening = New-ScheduledTaskTrigger -Daily -At "18:00"
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($triggerMorning, $triggerEvening) -Settings $settings -Description "myungli blog auto publish daily 10:00 and 18:00 (independent Playwright profile C:\myungli-profile)" | Out-Null
} catch {
    throw ("Could not register Task Scheduler task '" + $taskName + "'. Run this installer from an Administrator PowerShell window and retry. (" + $_.Exception.Message + ")")
}
$taskObj = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
$triggerCount = 0
if ($null -ne $taskObj) { $triggerCount = @($taskObj.Triggers).Count }
if ($triggerCount -ne 2) { throw ("Task Scheduler task '" + $taskName + "' was registered with " + $triggerCount + " trigger(s); expected 2 (10:00 and 18:00).") }
$taskInfo = Get-ScheduledTaskInfo -TaskName $taskName
Write-Host ("  Task registered: " + $taskName + " | triggers: " + $triggerCount + " (10:00, 18:00) | next run: " + $taskInfo.NextRunTime) -ForegroundColor Green

# Final validation
$allOk = $true
$required = @(
    (Join-Path $baseDir "publish_myungli.mjs"),
    (Join-Path $baseDir "run_myungli.ps1"),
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
$regTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($null -eq $regTask) {
    Write-Host "  MISSING task: MyungliAutoPublish" -ForegroundColor Red
    $allOk = $false
} elseif (@($regTask.Triggers).Count -ne 2) {
    Write-Host ("  BAD TRIGGERS: MyungliAutoPublish has " + @($regTask.Triggers).Count + " trigger(s), expected 2 (10:00 and 18:00)") -ForegroundColor Red
    $allOk = $false
}
if (-not $allOk) { throw "Validation failed: see the MISSING items above." }

$firstPost = @($queue.posts)[0]
Write-Host ""
Write-Host ("ALL READY - myungli independent publisher installed at " + $baseDir) -ForegroundColor Green
Write-Host ("  Queue: " + $postCount + " posts | first: " + $firstPost.id + " publishAfter=" + $firstPost.publishAfter)
Write-Host "  Schedule: 13 posts | 12-22~12-23 1/day warm-up, 12-24~12-28 2/day (10:00 info + 18:00 affiliate), 12-29 10:00 last"
$stateMsg = "created"
if (Test-Path $statePath) { $stateMsg = "kept (existing publish history)" }
Write-Host ("  state.json: " + $stateMsg + " | profile: " + $profileDir + " (kept untouched)")
Write-Host ("  Profile: " + $profileDir + " (myungli only, savejeong profile untouched)")
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1) Login once (Chrome window opens; log in as myungli + 2FA). 'Stay signed in' is checked automatically:"
Write-Host "     powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -Login"
Write-Host "  2) Safe pre-check (opens write screen, dumps DOM, does NOT publish):"
Write-Host "     powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -DryRun"
Write-Host "  3) Daily auto publish at 10:00 AND 18:00 is registered (Task Scheduler name: MyungliAutoPublish, 2 triggers, 8h apart)."
