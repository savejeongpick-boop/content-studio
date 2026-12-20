# setup_morning_0900.ps1 (Windows PowerShell 5.1+ One-Click Installer)
# Downloads collect_naver_morning.mjs (no secrets) -> creates run_naver_morning.ps1
# (reusing local Gmail App Password from C:\creator-advisor\run_creator_advisor.ps1)
# -> registers Windows Task Scheduler "NaverMorningDaily" at 09:00 KST daily.

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$baseDir = "C:\naver-publisher"
$logsDir = Join-Path $baseDir "logs"
New-Item -ItemType Directory -Force -Path $baseDir, $logsDir | Out-Null

# 1) Download collector script from public repo
$collectorUrl  = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-clip-pack/collect_naver_morning.mjs"
$collectorPath = Join-Path $baseDir "collect_naver_morning.mjs"
Invoke-WebRequest -Uri $collectorUrl -OutFile $collectorPath -UseBasicParsing
Write-Host "[1/3] Downloaded: $collectorPath" -ForegroundColor Green

# 2) Write local runner script (reads Gmail App Password from C:\creator-advisor\run_creator_advisor.ps1 at runtime)
$runnerPath = Join-Path $baseDir "run_naver_morning.ps1"
$runnerCode = @'
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$baseDir = "C:\naver-publisher"
$logsDir = Join-Path $baseDir "logs"
New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

$today = Get-Date -Format "yyyy-MM-dd"
$outFile = Join-Path $logsDir "morning-$today.json"

$raw = (ego-browser nodejs -e "await import('file:///C:/naver-publisher/collect_naver_morning.mjs')" 2>&1 | Out-String).Trim()
$body = ""
if (Test-Path $outFile) {
    $body = Get-Content -Raw -Encoding UTF8 $outFile
} else {
    $body = "ERROR: morning JSON not created.`n`n$raw"
}
if ($body.Length -gt 28000) {
    $body = $body.Substring(0, 28000)
}

# Read Gmail App Password from existing local CreatorAdvisor script (no secret hardcoded here)
$caScript = "C:\creator-advisor\run_creator_advisor.ps1"
$appPass = ""
if (Test-Path $caScript) {
    $m = [regex]::Match((Get-Content -Raw -Encoding UTF8 $caScript), '\$GmailAppPassword\s*=\s*"([^"]+)"')
    if ($m.Success) { $appPass = $m.Groups[1].Value }
}

if ([string]::IsNullOrWhiteSpace($appPass)) {
    Write-Host "WARNING: GmailAppPassword not found in $caScript" -ForegroundColor Yellow
    exit 1
}

$from = "savejeong.pick@gmail.com"
$to = "savejeong.pick@gmail.com"
$subject = "[NaverMorning-Daily] $today"
$secPass = ConvertTo-SecureString $appPass -AsPlainText -Force
$cred = New-Object System.Management.Automation.PSCredential ($from, $secPass)

Send-MailMessage -From $from -To $to -Subject $subject -Body $body `
    -SmtpServer "smtp.gmail.com" -Port 587 -UseSsl -Credential $cred -Encoding UTF8
Write-Host "Sent $subject" -ForegroundColor Green
'@
Set-Content -Path $runnerPath -Value $runnerCode -Encoding UTF8
Write-Host "[2/3] Created local runner: $runnerPath" -ForegroundColor Green

# 3) Register Task Scheduler daily at 09:00 KST
$taskName = "NaverMorningDaily"
$action   = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runnerPath`""
$trigger  = New-ScheduledTaskTrigger -Daily -At "09:00"
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
}
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "Daily 09:00 Naver morning audit via ego-browser -> email for 09:10 Pickle report" | Out-Null

Write-Host "[3/3] Registered Task Scheduler: $taskName (Daily 09:00)" -ForegroundColor Green
Write-Host ""
Write-Host "ALL DONE! At 09:00 PC collects Naver data and emails [NaverMorning-Daily]; Pickle reports at 09:10." -ForegroundColor Green
