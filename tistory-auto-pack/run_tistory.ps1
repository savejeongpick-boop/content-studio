# run_tistory.ps1 - wrapper for C:\tistory-publisher\publish_tistory.mjs (Tistory dodoapple0331 ONLY; separate from naver/clip tools)
# Task Scheduler runs: powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\tistory-publisher\run_tistory.ps1"
# Manual use:
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -CheckLogin
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -Login
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -PublishNow
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -DryRun -Rehearse
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -SelfTest
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -Plan
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -UpdateLog 102 -DryRun
#   powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -UpdateLog 102
# Pure ASCII only (Windows PowerShell 5.1 safe). Logs to C:\tistory-publisher\logs\tistory_run.log (UTF-8).

param(
    [switch]$Login,
    [switch]$CheckLogin,
    [switch]$PublishNow,
    [switch]$DryRun,
    [switch]$Rehearse,
    [switch]$Plan,
    [switch]$SelfTest,
    [string]$Post = "",
    [string]$UpdateLog = "",
    [switch]$AllowNoImages
)

$ErrorActionPreference = "Continue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { $OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$baseDir = "C:\tistory-publisher"
$profileDir = "C:\tistory-profile"
$logsDir = Join-Path $baseDir "logs"
if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Force -Path $logsDir | Out-Null }
$logFile = Join-Path $logsDir "tistory_run.log"
$mjs = Join-Path $baseDir "publish_tistory.mjs"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-RunLog {
    param([string]$Line)
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $text = "[" + $ts + "] " + $Line
    try { Write-Host $text } catch {}
    try { [System.IO.File]::AppendAllText($logFile, $text + "`r`n", $utf8NoBom) } catch {}
}

function Save-ScreenShot {
    param([string]$Path)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
        $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
        $g.Dispose()
        $bmp.Dispose()
        return $true
    } catch {
        return $false
    }
}

# -Rehearse only makes sense together with -DryRun (never publish during a rehearsal)
if ($Rehearse -and (-not $DryRun)) { $DryRun = $true }

$modeName = "live"
if ($Login) { $modeName = "login" }
elseif ($CheckLogin) { $modeName = "check-login" }
elseif ($PublishNow) { $modeName = "publish-now" }
elseif ($UpdateLog -ne "") {
    if ($DryRun) { $modeName = "update-log-dry-run" } else { $modeName = "update-log" }
}
elseif ($DryRun) { $modeName = "dry-run" }
elseif ($SelfTest) { $modeName = "selftest" }
elseif ($Plan) { $modeName = "plan" }

Write-RunLog "===== TISTORY RUN START mode=$modeName ====="

if (-not (Test-Path $mjs)) {
    Write-RunLog "ERROR: missing script: $mjs (re-run setup_tistory.ps1)"
    Write-RunLog "===== TISTORY RUN END exit=1 ====="
    exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    Write-RunLog "ERROR: node.exe not found in PATH. Install Node.js 18+ and re-run setup_tistory.ps1."
    Write-RunLog "===== TISTORY RUN END exit=1 ====="
    exit 1
}
$nodeExe = $nodeCmd.Source

# Scheduled live run only: if another auto-publish task is running right now (e.g. 09:00/10:00 naver packs), wait up to 120s,
# then exit 0 safely so the next scheduled run picks the post up. Tistory uses its own profile (C:\tistory-profile).
$isScheduledLive = (-not $Login) -and (-not $CheckLogin) -and (-not $PublishNow) -and (-not $DryRun) -and (-not $SelfTest) -and (-not $Plan) -and ($UpdateLog -eq "")
if ($isScheduledLive) {
    $watchTasks = @("NaverClipAutoUpload", "SavejeongBlogAuto", "MyungliAutoPublish", "MyungliShoppingAuto", "TistoryAutoPublish")
    foreach ($tn in $watchTasks) {
        try {
            $other = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
            if ($null -eq $other) { continue }
            if ([string]$other.State -ne "Running") { continue }
            # self task is Running while we are inside it -> only look at the other tasks
            if ($tn -eq "TistoryAutoPublish") { continue }
            Write-RunLog ($tn + " is RUNNING - waiting up to 120s so the two jobs never overlap...")
            for ($i = 0; $i -lt 12; $i++) {
                Start-Sleep -Seconds 10
                $other = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
                if ($null -eq $other -or [string]$other.State -ne "Running") { break }
            }
            if ($null -ne $other -and [string]$other.State -eq "Running") {
                Write-RunLog ("SKIP: " + $tn + " is still running - exiting safely without publishing (exit=0).")
                Write-RunLog "===== TISTORY RUN END exit=0 ====="
                exit 0
            }
        } catch {}
    }
}

# Profile lock pre-check: is another Chrome window holding C:\tistory-profile (PROFILE_BUSY)?
$busyOwners = @()
try {
    $chromeProcs = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue
    foreach ($cp in @($chromeProcs)) {
        try {
            if ($cp.CommandLine -and ([string]$cp.CommandLine).IndexOf($profileDir, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                $busyOwners += $cp
            }
        } catch {}
    }
} catch {}
if (@($busyOwners).Count -gt 0) {
    $stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
    $shot = Join-Path $logsDir ("profile_busy-" + $stamp + ".png")
    $saved = Save-ScreenShot -Path $shot
    Write-RunLog ("PROFILE_BUSY: " + $profileDir + " is already in use by another Chrome window. Close it and run again. screenshot=" + $shot + " saved=" + $saved)
    Write-RunLog "===== TISTORY RUN END exit=4 ====="
    exit 4
}

$argList = New-Object System.Collections.Generic.List[string]
[void]$argList.Add($mjs)
if ($Login) { [void]$argList.Add("--login") }
if ($CheckLogin) { [void]$argList.Add("--check-login") }
if ($PublishNow) { [void]$argList.Add("--publish-now") }
if ($DryRun) { [void]$argList.Add("--dry-run") }
if ($Rehearse) { [void]$argList.Add("--rehearse") }
if ($SelfTest) { [void]$argList.Add("--selftest") }
if ($Plan) { [void]$argList.Add("--plan") }
if ($Post -ne "") {
    [void]$argList.Add("--post")
    [void]$argList.Add($Post)
}
if ($UpdateLog -ne "") { [void]$argList.Add("--update-log=" + $UpdateLog) }
if ($AllowNoImages) { [void]$argList.Add("--allow-no-images") }
$argArr = $argList.ToArray()

Write-RunLog ("CMD: node " + ($argArr -join " "))

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$output = ""
$exitCode = 1
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $raw = (& $nodeExe @argArr 2>&1 | Out-String)
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($null -ne $raw) { $output = [string]$raw }
} catch {
    $output = "EXCEPTION: " + $_.Exception.Message
    $exitCode = 1
}
$sw.Stop()

if ($output.Length -gt 0) {
    $lines = $output -split "`r?`n"
    foreach ($ln in $lines) {
        $t = ([string]$ln).TrimEnd()
        if ($t.Length -gt 0) {
            Write-RunLog ("  | " + $t)
        }
    }
}

if ($exitCode -eq 4) {
    if ($output -match "IMAGES_REQUIRED") {
        Write-RunLog "IMAGES_REQUIRED (exit=4): this post has no images[] in post.json. Add images[{file, alt, position}] or pass -AllowNoImages explicitly."
    } else {
        $stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
        $shot = Join-Path $logsDir ("profile_busy-" + $stamp + ".png")
        $saved = Save-ScreenShot -Path $shot
        Write-RunLog ("PROFILE_BUSY (exit=4): screenshot=" + $shot + " saved=" + $saved)
    }
}
if ($exitCode -eq 2) {
    Write-RunLog "LOGIN_REQUIRED (exit=2): Tistory (Kakao) login was not confirmed. Run run_tistory.ps1 -CheckLogin (visible Chrome window opens; log in with Kakao)."
}

Write-RunLog ("===== TISTORY RUN END exit=" + $exitCode + " elapsed=" + [math]::Round($sw.Elapsed.TotalSeconds, 1) + "s =====")
exit $exitCode
