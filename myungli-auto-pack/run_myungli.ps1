# run_myungli.ps1 - wrapper for C:\myungli-publisher\publish_myungli.mjs (myungli only; does not use the savejeong/ego lite tool)
# Task Scheduler runs: powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\myungli-publisher\run_myungli.ps1"
# Manual use:
#   powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -Login
#   powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -DryRun -Rehearse
#   powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -SelfTest
#   powershell -ExecutionPolicy Bypass -File C:\myungli-publisher\run_myungli.ps1 -Plan
# Pure ASCII only (Windows PowerShell 5.1 safe). Logs to C:\myungli-publisher\logs\myungli_run.log (UTF-8).

param(
    [switch]$Login,
    [switch]$DryRun,
    [switch]$Rehearse,
    [switch]$Plan,
    [switch]$SelfTest,
    [string]$Post = ""
)

$ErrorActionPreference = "Continue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { $OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$baseDir = "C:\myungli-publisher"
$logsDir = Join-Path $baseDir "logs"
if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Force -Path $logsDir | Out-Null }
$logFile = Join-Path $logsDir "myungli_run.log"
$mjs = Join-Path $baseDir "publish_myungli.mjs"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-RunLog {
    param([string]$Line)
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $text = "[" + $ts + "] " + $Line
    try { Write-Host $text } catch {}
    try { [System.IO.File]::AppendAllText($logFile, $text + "`r`n", $utf8NoBom) } catch {}
}

# -Rehearse only makes sense together with -DryRun (never publish during a rehearsal)
if ($Rehearse -and (-not $DryRun)) { $DryRun = $true }

$modeName = "live"
if ($Login) { $modeName = "login" }
elseif ($DryRun) { $modeName = "dry-run" }
elseif ($SelfTest) { $modeName = "selftest" }
elseif ($Plan) { $modeName = "plan" }

Write-RunLog "===== MYUNGLI RUN START mode=$modeName ====="

if (-not (Test-Path $mjs)) {
    Write-RunLog "ERROR: missing script: $mjs (re-run setup_myungli.ps1)"
    Write-RunLog "===== MYUNGLI RUN END exit=1 ====="
    exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    Write-RunLog "ERROR: node.exe not found in PATH. Install Node.js 18+ and re-run setup_myungli.ps1."
    Write-RunLog "===== MYUNGLI RUN END exit=1 ====="
    exit 1
}
$nodeExe = $nodeCmd.Source

$argList = New-Object System.Collections.Generic.List[string]
[void]$argList.Add($mjs)
if ($Login) { [void]$argList.Add("--login") }
if ($DryRun) { [void]$argList.Add("--dry-run") }
if ($Rehearse) { [void]$argList.Add("--rehearse") }
if ($SelfTest) { [void]$argList.Add("--selftest") }
if ($Plan) { [void]$argList.Add("--plan") }
if ($Post -ne "") {
    [void]$argList.Add("--post")
    [void]$argList.Add($Post)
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

Write-RunLog ("===== MYUNGLI RUN END exit=" + $exitCode + " elapsed=" + [math]::Round($sw.Elapsed.TotalSeconds, 1) + "s =====")
exit $exitCode
