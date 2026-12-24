# run_cafe_daily.ps1 - wrapper for C:\naver-cafe-daily\cafe_daily_publish.mjs
#   Task Scheduler runs: powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\naver-cafe-daily\run_cafe_daily.ps1"
#   - 2026-12-24: BOTH cafes (moneysidejobnote, savejeongins) post with the savejeong account / C:\savejeong-profile.
#   - One run publishes at most 1 post per cafe (moneysidejobnote -> savejeongins, sequential, same profile).
#   - [WAIT] / [GAP_WAIT] / [QUEUE_EMPTY] / [NOT_OPENED] are normal (exit 0, no browser).
# Manual use:
#   powershell -ExecutionPolicy Bypass -File C:\naver-cafe-daily\run_cafe_daily.ps1
#   powershell -ExecutionPolicy Bypass -File C:\naver-cafe-daily\run_cafe_daily.ps1 -Plan
#   powershell -ExecutionPolicy Bypass -File C:\naver-cafe-daily\run_cafe_daily.ps1 -SelfTest
#   powershell -ExecutionPolicy Bypass -File C:\naver-cafe-daily\run_cafe_daily.ps1 -Cafe moneysidejobnote -Now "2026-12-24 19:05"
#   powershell -ExecutionPolicy Bypass -File C:\naver-cafe-daily\run_cafe_daily.ps1 -Cafe savejeongins -RetrySkipped
# Pure ASCII only (Windows PowerShell 5.1 safe). Logs to C:\naver-cafe-daily\logs\cafe_daily_run.log (UTF-8).

param(
    [ValidateSet("all", "moneysidejobnote", "savejeongins", "myungli", "savejeong")]
    [string]$Cafe = "all",
    [string]$Now = "",
    [switch]$Plan,
    [switch]$SelfTest,
    [switch]$RetryUnverified,
    [switch]$RetrySkipped
)

$ErrorActionPreference = "Continue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { $OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$baseDir = "C:\naver-cafe-daily"
$logsDir = Join-Path $baseDir "logs"
if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Force -Path $logsDir | Out-Null }
$logFile = Join-Path $logsDir "cafe_daily_run.log"
$mjs = Join-Path $baseDir "cafe_daily_publish.mjs"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-RunLog {
    param([string]$Line)
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $text = "[" + $ts + "] " + $Line
    try { Write-Host $text } catch {}
    try { [System.IO.File]::AppendAllText($logFile, $text + "`r`n", $utf8NoBom) } catch {}
}

$modeName = "live"
if ($SelfTest) { $modeName = "selftest" }
elseif ($Plan) { $modeName = "plan" }

Write-RunLog "===== CAFE DAILY RUN START mode=$modeName cafe=$Cafe now=$Now ====="

if (-not (Test-Path $mjs)) {
    Write-RunLog "ERROR: missing script: $mjs (re-run setup_cafe_daily.ps1)"
    Write-RunLog "===== CAFE DAILY RUN END exit=1 ====="
    exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    Write-RunLog "ERROR: node.exe not found in PATH. Install Node.js 18+ and re-run setup_cafe_daily.ps1."
    Write-RunLog "===== CAFE DAILY RUN END exit=1 ====="
    exit 1
}
$nodeExe = $nodeCmd.Source

$argList = New-Object System.Collections.Generic.List[string]
[void]$argList.Add($mjs)
if ($SelfTest) {
    [void]$argList.Add("--selftest")
} else {
    if ($Plan) {
        [void]$argList.Add("--plan")
        [void]$argList.Add("--cafe")
        [void]$argList.Add($Cafe)
    } else {
        [void]$argList.Add("--cafe")
        [void]$argList.Add($Cafe)
    }
    if ($Now -ne "") {
        [void]$argList.Add("--now")
        [void]$argList.Add($Now)
    }
    if ($RetryUnverified) { [void]$argList.Add("--retry-unverified") }
    if ($RetrySkipped) { [void]$argList.Add("--retry-skipped") }
}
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

if ($exitCode -eq 2) {
    Write-RunLog "LOGIN_REQUIRED (exit=2): Naver login was not confirmed. Open Chrome with the matching profile, log in, then run again."
}
if ($exitCode -eq 4) {
    Write-RunLog "PROFILE_BUSY / LOCK (exit=4): close the Chrome window using that profile (or wait 15 min for run.lock) and run again."
}
if ($exitCode -eq 6) {
    Write-RunLog "CAPTCHA (exit=6): solve it manually in the opened Chrome window, then run again."
}
if ($exitCode -eq 7) {
    Write-RunLog "UI_FAILED (exit=7): check logs err_*.png / diag_*.json. If it says permission/error on the write page, confirm the savejeong account is a member of that cafe with write permission (manager delegation accepted / sub-manager / member level)."
}

Write-RunLog ("===== CAFE DAILY RUN END exit=" + $exitCode + " elapsed=" + [math]::Round($sw.Elapsed.TotalSeconds, 1) + "s =====")
exit $exitCode
