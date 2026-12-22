# run_social_ai.ps1 - wrapper for C:\social-ai-publisher\publish_social_ai.mjs (AI video -> Instagram Reels / Threads / X ONLY)
# Task Scheduler runs: powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\social-ai-publisher\run_social_ai.ps1"
# Manual use:
#   powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -LoginOnly
#   powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -Now
#   powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -Plan
#   powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -SelfTest
#   powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -Now -Platform ig,x
# Pure ASCII only (Windows PowerShell 5.1 safe). Logs to C:\social-ai-publisher\logs\social_ai_run.log (UTF-8).

param(
    [switch]$LoginOnly,
    [switch]$Now,
    [switch]$DryRun,
    [switch]$Plan,
    [switch]$SelfTest,
    [string]$Platform = "all",
    [string]$Post = "",
    [switch]$Force
)

$ErrorActionPreference = "Continue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { $OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$baseDir = "C:\social-ai-publisher"
$profileDir = "C:\social-ai-profile"
$logsDir = Join-Path $baseDir "logs"
if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Force -Path $logsDir | Out-Null }
$logFile = Join-Path $logsDir "social_ai_run.log"
$mjs = Join-Path $baseDir "publish_social_ai.mjs"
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

$modeName = "live"
if ($LoginOnly) { $modeName = "login-only" }
elseif ($Now) { $modeName = "now" }
elseif ($DryRun) { $modeName = "dry-run" }
elseif ($Plan) { $modeName = "plan" }
elseif ($SelfTest) { $modeName = "selftest" }

Write-RunLog "===== SOCIAL AI RUN START mode=$modeName platform=$Platform ====="

if (-not (Test-Path $mjs)) {
    Write-RunLog "ERROR: missing script: $mjs (re-run setup_social_ai.ps1)"
    Write-RunLog "===== SOCIAL AI RUN END exit=1 ====="
    exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    Write-RunLog "ERROR: node.exe not found in PATH. Install Node.js 18+ and re-run setup_social_ai.ps1."
    Write-RunLog "===== SOCIAL AI RUN END exit=1 ====="
    exit 1
}
$nodeExe = $nodeCmd.Source

# Profile lock pre-check (browser modes only): is another Chrome window holding C:\social-ai-profile?
if (($modeName -ne "plan") -and ($modeName -ne "selftest")) {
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
        Write-RunLog "===== SOCIAL AI RUN END exit=4 ====="
        exit 4
    }
}

$argList = New-Object System.Collections.Generic.List[string]
[void]$argList.Add($mjs)
if ($LoginOnly) { [void]$argList.Add("--login-only") }
if ($Now) { [void]$argList.Add("--now") }
if ($DryRun) { [void]$argList.Add("--dry-run") }
if ($Plan) { [void]$argList.Add("--plan") }
if ($SelfTest) { [void]$argList.Add("--selftest") }
if ($Platform -ne "") {
    [void]$argList.Add("--platform")
    [void]$argList.Add($Platform)
}
if ($Post -ne "") {
    [void]$argList.Add("--post")
    [void]$argList.Add($Post)
}
if ($Force) { [void]$argList.Add("--force") }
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
    $stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
    $shot = Join-Path $logsDir ("profile_busy-" + $stamp + ".png")
    $saved = Save-ScreenShot -Path $shot
    Write-RunLog ("PROFILE_BUSY (exit=4): screenshot=" + $shot + " saved=" + $saved)
}
if ($exitCode -eq 2) {
    Write-RunLog "LOGIN_REQUIRED (exit=2): a platform login was not confirmed within 180s. Run run_social_ai.ps1 -LoginOnly (visible Chrome window opens; log in there)."
}
if ($exitCode -eq 3) {
    Write-RunLog "WRONG_ACCOUNT (exit=3): another account is logged in. Nothing was uploaded. Log out and log in with the expected account."
}
if ($exitCode -eq 5) {
    Write-RunLog "UNCONFIRMED (exit=5): upload clicked but completion was not confirmed. Check the app first, then edit state.json or rerun with -Force."
}
if ($exitCode -eq 6) {
    Write-RunLog "CAPTCHA (exit=6): security verification detected. Open the app on this PC and check manually."
}

Write-RunLog ("===== SOCIAL AI RUN END exit=" + $exitCode + " elapsed=" + [math]::Round($sw.Elapsed.TotalSeconds, 1) + "s =====")
exit $exitCode
