# setup_clip_scheduler.ps1 (Windows PowerShell 5.1+ One-Click Auto Installer)
# Downloads all Naver Clip v3 assets from GitHub Release -> creates folders -> renames queue -> registers Task Scheduler (01:00 / 09:00)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$releaseBase = "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-clip-pack"
$baseDir  = "C:\naver-publisher"
$clipsDir = Join-Path $baseDir "clips"
$logsDir  = Join-Path $baseDir "logs"

# 1) Create folders
New-Item -ItemType Directory -Force -Path $baseDir, $clipsDir, $logsDir | Out-Null
Write-Host "[1/3] Folders ready: $baseDir" -ForegroundColor Cyan

function Download-Asset {
  param(
    [string]$RemoteName,
    [string]$DestPath
  )
  $url = "$releaseBase/$RemoteName"
  Write-Host "  Downloading $RemoteName ..." -ForegroundColor Gray
  Invoke-WebRequest -Uri $url -OutFile $DestPath -UseBasicParsing
  if (-not (Test-Path $DestPath)) {
    throw "Download failed: $RemoteName"
  }
  $size = (Get-Item $DestPath).Length
  if ($size -lt 100) {
    throw "Downloaded file too small ($size bytes): $RemoteName"
  }
  $mb = [math]::Round($size / 1MB, 2)
  Write-Host "  OK: $DestPath ($mb MB)" -ForegroundColor Green
}

# 2) Download script + queue (auto-saved as queue.json) + 5 videos
Write-Host "[2/3] Downloading files from GitHub Release..." -ForegroundColor Cyan
Download-Asset -RemoteName "upload_naver_clip.mjs" -DestPath (Join-Path $baseDir "upload_naver_clip.mjs")
Download-Asset -RemoteName "clips_queue.json"      -DestPath (Join-Path $clipsDir "queue.json")

$videos = @(
  "ep06_pudding_v3_clip.mp4",
  "ep07_marshmallow_v3_clip.mp4",
  "ep08_tonkatsu_v3_clip.mp4",
  "ep09_freshcream_v3_clip.mp4",
  "ep10_jjajangmyeon_v3_clip.mp4"
)
foreach ($v in $videos) {
  Download-Asset -RemoteName $v -DestPath (Join-Path $clipsDir $v)
}

# 3) Register Windows Task Scheduler (Daily 01:00 and 09:00 KST, 8-hour gap)
Write-Host "[3/3] Registering Windows Task Scheduler (01:00 / 09:00)..." -ForegroundColor Cyan
$egoPath = (Get-Command ego-browser -ErrorAction SilentlyContinue).Source
if (-not $egoPath) {
  $egoPath = "ego-browser"
}
$argLine = 'nodejs -e "await import(''file:///C:/naver-publisher/upload_naver_clip.mjs'')"'

$action   = New-ScheduledTaskAction -Execute $egoPath -Argument $argLine
$trigger1 = New-ScheduledTaskTrigger -Daily -At "01:00"
$trigger2 = New-ScheduledTaskTrigger -Daily -At "09:00"
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

$taskName = "NaverClipAutoUpload"
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
}

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($trigger1, $trigger2) -Settings $settings -Description "Naver Clip auto upload daily 01:00 / 09:00 (8h gap)" | Out-Null

Write-Host ""
Write-Host "ALL DONE! NaverClipAutoUpload scheduled daily at 01:00 and 09:00." -ForegroundColor Green
Write-Host "Files: $baseDir (queue: $clipsDir\queue.json, videos: 5)" -ForegroundColor Green
