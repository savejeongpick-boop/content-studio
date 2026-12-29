<#
  네이버 카페 공식 OAuth 2.0 API 자동 발행기  (2026-12-29 · v1.0)
  ---------------------------------------------------------------
  · Windows PowerShell 5.1 호환 (추가 설치 0 · 추가 비용 0원)
  · 원영님 PC 로컬 토큰(C:\naver-oauth\naver_token.json)만 읽으며
    토큰·Client ID·Secret 값을 화면/로그/외부로 내보내지 않습니다.
  · 1회 실행당 최대 1건 발행 · 최소 270분(4시간 30분) 간격 강제 · 중복 발행 차단
  · C:\naver-oauth\STOP 파일이 있으면 즉시 중단(exit 0)
  · 공식 API: POST https://openapi.naver.com/v1/cafe/{clubid}/menu/{menuid}/articles
    (MS949 multipart/form-data — 2026-12-29 실발행 200 OK 규격 그대로)

  사용법
    미리보기(발행 안 함):  powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -DryRun
    지금 1건 발행:        powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1
    자동 실행 등록:        ... -InstallTask      (매일 09:30 / 14:00 / 18:30 = 270분 간격)
    자동 실행 해제:        ... -UninstallTask

  종료 코드
    0  정상(발행 완료 / 할 일 없음 / 간격 대기 / STOP)  2 토큰 파일 없음·읽기 불가
    3  토큰 만료·무효(갱신 실패 포함)                    4  MS949로 표현 불가한 문자
    5  API 발행 실패(응답 받음)                          6  응답 없음(결과 불확실—건너뜀)
    10 큐 파일 없음
#>
[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$InstallTask,
    [switch]$UninstallTask,
    [switch]$ForceRefresh,
    [string]$QueuePath = '',
    [string]$OAuthDir = 'C:\naver-oauth',
    [string]$TaskName = 'NaverCafeOfficialAuto',
    [string]$ScheduleTimes = '09:30,14:00,18:30'
)

$ErrorActionPreference = 'Stop'
$script:ScriptDir = $PSScriptRoot
if (-not $script:ScriptDir) { $script:ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $QueuePath) { $QueuePath = Join-Path $script:ScriptDir 'cafe_queue.json' }

$TokenPath  = Join-Path $OAuthDir 'naver_token.json'
$StatePath  = Join-Path $OAuthDir 'state.json'
$StopPath   = Join-Path $OAuthDir 'STOP'
$ClientPath = Join-Path $OAuthDir 'naver_client.json'
$LogDir     = Join-Path $script:ScriptDir 'logs'
$script:LogFile = $null

# ------------------------------------------------------------------ 로그
function Initialize-Log {
    try {
        if (-not (Test-Path -LiteralPath $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
        $script:LogFile = Join-Path $LogDir ('publish_' + (Get-Date -Format 'yyyyMMdd') + '.log')
    } catch { $script:LogFile = $null }
}
function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    $line = ('[{0}] [{1}] {2}' -f $stamp, $Level, $Message)
    if ($Level -eq 'ERROR') { Write-Host $line -ForegroundColor Red }
    elseif ($Level -eq 'WARN') { Write-Host $line -ForegroundColor Yellow }
    elseif ($Level -eq 'OK') { Write-Host $line -ForegroundColor Green }
    else { Write-Host $line }
    if ($script:LogFile) {
        try { [IO.File]::AppendAllText($script:LogFile, $line + "`r`n", (New-Object System.Text.UTF8Encoding($false))) } catch {}
    }
}

# ------------------------------------------------------------------ JSON / 시간 / 인코딩 도우미
function Read-JsonFile {
    param([string]$Path)
    $raw = [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8)
    if ($raw.Length -gt 0 -and [int]$raw[0] -eq 0xFEFF) { $raw = $raw.Substring(1) }
    return ($raw | ConvertFrom-Json)
}
function Write-JsonFile {
    param([string]$Path, $Object, [int]$Depth = 10)
    $json = ($Object | ConvertTo-Json -Depth $Depth)
    $tmp = $Path + '.tmp'
    [IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmp -Destination $Path -Force
}
function Get-JsonProp {
    param($Obj, [string]$Name)
    if ($null -eq $Obj) { return $null }
    $p = $Obj.PSObject.Properties[$Name]
    if ($null -eq $p) { return $null }
    return $p.Value
}
function Test-IdListed {
    param($List, [string]$Id)
    foreach ($x in @($List)) { if ([string]$x -eq $Id) { return $true } }
    return $false
}
function Get-UtcNowText {
    return [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ', [Globalization.CultureInfo]::InvariantCulture)
}
function Get-Ms949Encoding {
    try { return [Text.Encoding]::GetEncoding(949) }
    catch {
        try {
            [Text.Encoding]::RegisterProvider([System.Text.CodePagesEncodingProvider]::Instance)
            return [Text.Encoding]::GetEncoding(949)
        } catch {
            throw 'MS949 인코딩을 사용할 수 없습니다. Windows PowerShell 5.1(powershell.exe)에서 실행해 주세요.'
        }
    }
}

# ------------------------------------------------------------------ 작업 스케줄러
function Install-PublisherTask {
    try { Import-Module ScheduledTasks -ErrorAction Stop } catch {
        Write-Log ("ScheduledTasks 모듈을 불러오지 못했습니다: {0}" -f $_.Exception.Message) 'ERROR'
        return $false
    }
    $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if (-not (Test-Path -LiteralPath $psExe)) { $psExe = 'powershell.exe' }
    $scriptFile = Join-Path $script:ScriptDir 'publish_cafe_official.ps1'
    $arg = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $scriptFile + '"'
    $action = New-ScheduledTaskAction -Execute $psExe -Argument $arg -WorkingDirectory $script:ScriptDir
    $times = @($ScheduleTimes.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $triggers = @()
    foreach ($t in $times) {
        $at = [DateTime]::ParseExact($t, 'HH:mm', [Globalization.CultureInfo]::InvariantCulture)
        $triggers += (New-ScheduledTaskTrigger -Daily -At $at)
    }
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Description '네이버 카페 공식 API 자동 발행 (1회 1건 · 최소 270분 간격)' -Force | Out-Null
    Write-Log ("작업 스케줄러 등록 완료: {0} · 매일 {1}" -f $TaskName, ($times -join ' / ')) 'OK'
    try {
        $info = Get-ScheduledTaskInfo -TaskName $TaskName
        if ($info.NextRunTime) { Write-Log ("다음 실행 예정: {0}" -f $info.NextRunTime.ToString('yyyy-MM-dd HH:mm')) }
    } catch {}
    return $true
}

# ------------------------------------------------------------------ 토큰 갱신
function Get-ClientCredentials {
    $cid = $env:NAVER_CLIENT_ID
    $csec = $env:NAVER_CLIENT_SECRET
    if ($cid -and $csec) { return @{ client_id = ([string]$cid).Trim(); client_secret = ([string]$csec).Trim(); source = 'env' } }
    if (Test-Path -LiteralPath $ClientPath) {
        try {
            $c = Read-JsonFile $ClientPath
            $id = Get-JsonProp $c 'client_id'
            $sec = Get-JsonProp $c 'client_secret'
            if (-not $id) { $id = Get-JsonProp $c 'NAVER_CLIENT_ID' }
            if (-not $sec) { $sec = Get-JsonProp $c 'NAVER_CLIENT_SECRET' }
            if ($id -and $sec) { return @{ client_id = ([string]$id).Trim(); client_secret = ([string]$sec).Trim(); source = 'file' } }
        } catch {}
    }
    return $null
}
function Invoke-TokenRefresh {
    param($TokenObj)
    $creds = Get-ClientCredentials
    if (-not $creds) { return @{ ok = $false; reason = 'no_client_credentials' } }
    $rt = [string](Get-JsonProp $TokenObj 'refresh_token')
    if (-not $rt) { return @{ ok = $false; reason = 'no_refresh_token' } }
    $u = 'https://nid.naver.com/oauth2.0/token?grant_type=refresh_token&client_id=' + [Uri]::EscapeDataString($creds.client_id) + '&client_secret=' + [Uri]::EscapeDataString($creds.client_secret) + '&refresh_token=' + [Uri]::EscapeDataString($rt)
    $resp = $null
    try { $resp = Invoke-RestMethod -Uri $u -Method Get -TimeoutSec 30 } catch {
        return @{ ok = $false; reason = ('http_error: ' + $_.Exception.Message) }
    }
    if ($resp -and (Get-JsonProp $resp 'access_token')) {
        $newRt = [string](Get-JsonProp $resp 'refresh_token')
        if (-not $newRt) { $newRt = $rt }
        $newTok = [ordered]@{
            access_token  = [string](Get-JsonProp $resp 'access_token')
            refresh_token = $newRt
            token_type    = [string](Get-JsonProp $resp 'token_type')
            expires_in    = [string](Get-JsonProp $resp 'expires_in')
            obtained_at_utc = (Get-UtcNowText)
        }
        Write-JsonFile -Path $TokenPath -Object $newTok
        return @{ ok = $true; access_token = $newTok.access_token }
    }
    $desc = [string](Get-JsonProp $resp 'error_description')
    if (-not $desc) { $desc = [string](Get-JsonProp $resp 'error') }
    return @{ ok = $false; reason = ('token_error: ' + $desc) }
}

# ------------------------------------------------------------------ 발행 요청
function New-MultipartBody {
    param([string]$Subject, [string]$Content, [bool]$OpenYn, $Encode)
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $boundary = '----PickleBoundary' + [Guid]::NewGuid().ToString('N')
    $ms = New-Object System.IO.MemoryStream
    $openVal = 'false'
    if ($OpenYn) { $openVal = 'true' }
    $fields = @(
        @{ k = 'subject'; v = $Subject; enc = $Encode },
        @{ k = 'content'; v = $Content; enc = $Encode },
        @{ k = 'openyn';  v = $openVal; enc = $utf8 }
    )
    foreach ($f in $fields) {
        $hdr = $utf8.GetBytes(("--{0}`r`nContent-Disposition: form-data; name=`"{1}`"`r`n`r`n" -f $boundary, $f.k))
        $val = $f.enc.GetBytes([string]$f.v)
        $crlf = $utf8.GetBytes("`r`n")
        $ms.Write($hdr, 0, $hdr.Length)
        $ms.Write($val, 0, $val.Length)
        $ms.Write($crlf, 0, $crlf.Length)
    }
    $end = $utf8.GetBytes(("--{0}--`r`n" -f $boundary))
    $ms.Write($end, 0, $end.Length)
    $bytes = $ms.ToArray()
    $ms.Dispose()
    return @{ boundary = $boundary; bytes = $bytes }
}
function Send-CafeArticle {
    param([string]$ClubId, [int]$MenuId, [string]$AccessToken, [byte[]]$Body, [string]$Boundary)
    $url = 'https://openapi.naver.com/v1/cafe/' + $ClubId + '/menu/' + $MenuId + '/articles'
    $out = @{ http = 0; body = ''; error = $null; no_response = $false }
    try {
        $resp = Invoke-WebRequest -Uri $url -Method Post -Headers @{ Authorization = ('Bearer ' + $AccessToken) } -ContentType ('multipart/form-data; boundary=' + $Boundary) -Body $Body -UseBasicParsing -TimeoutSec 60
        $out.http = [int]$resp.StatusCode
        $out.body = [string]$resp.Content
    } catch {
        $ex = $_.Exception
        if ($ex.Response) {
            try { $out.http = [int]$ex.Response.StatusCode } catch {}
            try {
                $rs = $ex.Response.GetResponseStream()
                if ($rs) { $sr = New-Object System.IO.StreamReader($rs, [Text.Encoding]::UTF8); $out.body = $sr.ReadToEnd(); $sr.Close() }
            } catch {}
        }
        if ((-not $out.body) -and $_.ErrorDetails -and $_.ErrorDetails.Message) { $out.body = [string]$_.ErrorDetails.Message }
        if ($out.http -eq 0) { $out.no_response = $true; $out.error = $ex.Message }
    }
    return $out
}

# ================================================================== 메인
Initialize-Log
$mode = 'LIVE'
if ($DryRun) { $mode = 'DRY-RUN' }
if ($InstallTask) { $mode = 'INSTALL-TASK' }
if ($UninstallTask) { $mode = 'UNINSTALL-TASK' }
Write-Log ('===== 네이버 카페 공식 API 발행기 시작 (mode={0}) =====' -f $mode)

if ($InstallTask) {
    if (Install-PublisherTask) { exit 0 } else { exit 11 }
}
if ($UninstallTask) {
    try {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop
        Write-Log ('자동 실행 해제 완료: {0}' -f $TaskName) 'OK'
        exit 0
    } catch {
        Write-Log ('자동 실행 해제 실패(없거나 권한 없음): {0}' -f $_.Exception.Message) 'WARN'
        exit 0
    }
}

# ---- 큐 읽기
if (-not (Test-Path -LiteralPath $QueuePath)) {
    Write-Log ('큐 파일이 없습니다: {0}' -f $QueuePath) 'ERROR'
    exit 10
}
try { $queue = Read-JsonFile $QueuePath } catch {
    Write-Log ('큐 파일을 읽지 못했습니다: {0}' -f $_.Exception.Message) 'ERROR'
    exit 10
}
$items = @($queue.items)
if ($items.Count -eq 0) { Write-Log '큐가 비어 있습니다.' 'WARN'; exit 0 }
$minGap = 270
$polGap = Get-JsonProp (Get-JsonProp $queue 'policy') 'scheduled_min_gap_minutes'
if ($polGap) { $minGap = [int]$polGap }

# ---- state 읽기
$published = @()
$uncertain = @()
$history = @()
$lastPublished = $null
$lastArticleId = $null
$lastArticleUrl = $null
if (Test-Path -LiteralPath $StatePath) {
    try {
        $s = Read-JsonFile $StatePath
        $published = @((Get-JsonProp $s 'published_ids') | Where-Object { $_ })
        $uncertain = @((Get-JsonProp $s 'uncertain_ids') | Where-Object { $_ })
        $history   = @((Get-JsonProp $s 'history') | Where-Object { $_ })
        $lastPublished   = Get-JsonProp $s 'last_published_at_utc'
        $lastArticleId   = Get-JsonProp $s 'last_article_id'
        $lastArticleUrl  = Get-JsonProp $s 'last_article_url'
    } catch {
        Write-Log ('state.json 읽기 실패 — 새 상태로 진행합니다: {0}' -f $_.Exception.Message) 'WARN'
    }
}

# ---- STOP
$stopActive = Test-Path -LiteralPath $StopPath
if ($stopActive) {
    Write-Log ('STOP 파일 감지: {0} — 자동 발행을 중단합니다. 계속하려면 이 파일을 지우세요.' -f $StopPath) 'WARN'
    if (-not $DryRun) { exit 0 }
}

# ---- 다음 대상
$remaining = @()
$heldCount = 0
foreach ($it in $items) {
    $id = [string](Get-JsonProp $it 'id')
    if (-not $id) { continue }
    $holdVal = Get-JsonProp $it 'hold'
    if ($holdVal -eq $true) { $heldCount = $heldCount + 1; continue }
    if (Test-IdListed $published $id) { continue }
    if (Test-IdListed $uncertain $id) { continue }
    $remaining += $it
}

$nowUtc = [DateTime]::UtcNow
$gapOk = $true
$gapWaitMin = 0.0
if ($lastPublished) {
    try {
        $lastStr = [string]$lastPublished
        if ($lastPublished -is [datetime]) { $lastStr = ([datetime]$lastPublished).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ', [Globalization.CultureInfo]::InvariantCulture) }
        $lastDt = [DateTimeOffset]::Parse($lastStr, [Globalization.CultureInfo]::InvariantCulture).UtcDateTime
        $elapsedMin = ($nowUtc - $lastDt).TotalMinutes
        if ($elapsedMin -lt $minGap) { $gapOk = $false; $gapWaitMin = $minGap - $elapsedMin }
    } catch { Write-Log ('last_published_at_utc 해석 실패: {0}' -f $lastPublished) 'WARN' }
}

Write-Log ('---- 발행 대기 현황 ----')
Write-Log ('큐 전체 {0}편 · 발행 완료 {1}편 · 확인불가(건너뜀) {2}편 · 보류(hold) {3}편 · 발행 대상 남음 {4}편 · 최소 간격 {5}분' -f $items.Count, $published.Count, $uncertain.Count, $heldCount, $remaining.Count, $minGap)
if ($lastPublished) {
    Write-Log ('마지막 발행(UTC): {0} · 270분 간격 통과: {1}' -f $lastPublished, $gapOk)
} else {
    Write-Log '첫 발행입니다(간격 제한 없음).'
}
if (-not $gapOk) {
    Write-Log ('GAP_WAIT: 최소 {0}분 간격까지 약 {1:N0}분 남았습니다. 지금은 발행하지 않습니다.' -f $minGap, $gapWaitMin) 'WARN'
}

if ($remaining.Count -eq 0) {
    Write-Log ('QUEUE_EMPTY — 발행할 글이 없습니다. (전체 {0} · 발행 {1} · 확인불가 {2} · 보류(hold) {3})' -f $items.Count, $published.Count, $uncertain.Count, $heldCount) 'OK'
    exit 0
}

$next = $remaining[0]
$itemId   = [string](Get-JsonProp $next 'id')
$cafeSlug = [string](Get-JsonProp $next 'cafe_slug')
$clubid   = [string](Get-JsonProp $next 'clubid')
$menuId   = [int](Get-JsonProp $next 'menuid')
$board    = [string](Get-JsonProp $next 'board_name')
$subject  = [string](Get-JsonProp $next 'subject')
$contentHtml = [string](Get-JsonProp $next 'content_html')
$openynVal = Get-JsonProp $next 'openyn'
$openyn = $true
if ($null -ne $openynVal) { $openyn = [bool]$openynVal }

$ms949 = Get-Ms949Encoding
$subjOk = $false
$contOk = $false
try {
    $subjOk = ($ms949.GetString($ms949.GetBytes($subject)) -ceq $subject)
    $contOk = ($ms949.GetString($ms949.GetBytes($contentHtml)) -ceq $contentHtml)
} catch { $subjOk = $false; $contOk = $false }

$subjBytes = 0
$contBytes = 0
try { $subjBytes = $ms949.GetByteCount($subject) } catch {}
try { $contBytes = $ms949.GetByteCount($contentHtml) } catch {}
$plainChars = ([regex]::Replace($contentHtml, '<[^>]+>', '')).Length

Write-Log ('다음 발행 대상: [{0}] {1} · clubid {2} · menuId {3} ({4})' -f $itemId, $cafeSlug, $clubid, $menuId, $board)
Write-Log ('  제목: {0}' -f $subject)
Write-Log ('  제목 MS949 {0}바이트 · 본문 MS949 {1}바이트 · 본문 글자수 {2}자(태그 포함) · openyn {3}' -f $subjBytes, $contBytes, $plainChars, $openyn)
Write-Log ('  MS949 무손실: 제목 {0} · 본문 {1}' -f $subjOk, $contOk)

# ---- 예정 시각(publish_after) 확인 — 그 시각 전에는 발행하지 않음
$publishAfter = [string](Get-JsonProp $next 'publish_after')
if (-not $publishAfter) { $publishAfter = [string](Get-JsonProp $next 'scheduled_at') }
$paOk = $true
$paKst = ''
if ($publishAfter) {
    try {
        $paDto = [DateTimeOffset]::Parse($publishAfter, [Globalization.CultureInfo]::InvariantCulture)
        $paOk = ($nowUtc -ge $paDto.UtcDateTime)
        $paKst = $paDto.ToOffset([TimeSpan]::FromHours(9)).ToString('yyyy-MM-dd HH:mm') + ' KST'
        Write-Log ('  예정 시각(publish_after): {0} · 지금 발행 가능: {1}' -f $paKst, $paOk)
    } catch { Write-Log ('  publish_after 해석 실패(무시): {0}' -f $publishAfter) 'WARN' }
}
if (-not $paOk) {
    Write-Log ('PUBLISH_AFTER_WAIT: 다음 글은 {0} 이후에 발행합니다. 지금은 대기합니다.' -f $paKst) 'WARN'
}

# ---- 토큰 상태
$tokExists = Test-Path -LiteralPath $TokenPath
$tokObj = $null
$accessToken = ''
$tokenAgeMin = -1.0
$canRefresh = $false
if ($tokExists) {
    try { $tokObj = Read-JsonFile $TokenPath } catch { $tokObj = $null }
    if ($tokObj) { $accessToken = [string](Get-JsonProp $tokObj 'access_token') }
    try { $tokenAgeMin = ((Get-Date).ToUniversalTime() - (Get-Item -LiteralPath $TokenPath).LastWriteTimeUtc).TotalMinutes } catch {}
    $creds = Get-ClientCredentials
    $canRefresh = ($null -ne $creds) -and ([string](Get-JsonProp $tokObj 'refresh_token') -ne '')
}

if ($DryRun) {
    if (-not $tokExists) { Write-Log ('토큰 파일: 없음 ({0}) — 먼저 OAuth 승인이 필요합니다.' -f $TokenPath) 'WARN' }
    elseif (-not $accessToken) { Write-Log ('토큰 파일은 있으나 access_token이 없습니다: {0}' -f $TokenPath) 'WARN' }
    else { Write-Log ('토큰 파일: 있음 (파일 나이 {0:N1}분 · 50분 이상이면 갱신 필요) · 자동 갱신 가능: {1}' -f $tokenAgeMin, $canRefresh) }
    Write-Log 'DRY-RUN 완료: 실제 POST 호출 0건 · state.json 변경 없음.' 'OK'
    exit 0
}

if (-not $gapOk) { exit 0 }
if (-not $paOk) { exit 0 }

if (-not $tokExists) {
    Write-Log ('토큰 파일이 없습니다: {0} — 먼저 OAuth 승인이 필요합니다.' -f $TokenPath) 'ERROR'
    exit 2
}
if (-not $tokObj) {
    Write-Log ('토큰 파일을 읽지 못했습니다: {0}' -f $TokenPath) 'ERROR'
    exit 2
}
if (-not $accessToken) { Write-Log ('토큰 파일에 access_token이 없습니다: {0}' -f $TokenPath) 'ERROR'; exit 2 }

# ---- 토큰 갱신(필요 시)
$refreshNote = 'not_needed'
if ($ForceRefresh -or ($tokenAgeMin -ge 50)) {
    $rr = Invoke-TokenRefresh -TokenObj $tokObj
    if ($rr.ok) {
        $accessToken = [string]$rr.access_token
        $refreshNote = 'refreshed'
        Write-Log 'access_token 갱신 완료 (값은 출력하지 않음).' 'OK'
    } else {
        $refreshNote = 'failed: ' + $rr.reason
        Write-Log ('토큰 갱신 실패: {0} — 기존 access_token으로 시도합니다.' -f $rr.reason) 'WARN'
        if ($rr.reason -eq 'no_client_credentials') {
            Write-Log ('  해결: {0} 파일에 client_id/client_secret을 저장하거나 환경변수 NAVER_CLIENT_ID/NAVER_CLIENT_SECRET을 설정하세요.' -f $ClientPath) 'WARN'
        }
    }
}

if (-not $subjOk -or -not $contOk) {
    Write-Log ('MS949로 표현할 수 없는 문자(이모지 등)가 있어 발행하지 않습니다: [{0}]' -f $itemId) 'ERROR'
    exit 4
}

# ---- 발행 (POST 1건)
$mp = New-MultipartBody -Subject $subject -Content $contentHtml -OpenYn $openyn -Encode $ms949
$res = Send-CafeArticle -ClubId $clubid -MenuId $menuId -AccessToken $accessToken -Body $mp.bytes -Boundary $mp.boundary

$parsed = $null
if ($res.body) { try { $parsed = ($res.body | ConvertFrom-Json) } catch { $parsed = $null } }
$msgStatus = ''
$artId = $null
$artUrl = ''
$errCode = ''
$errMsg = ''
$msgNode = Get-JsonProp $parsed 'message'
if ($msgNode) {
    $msgStatus = [string](Get-JsonProp $msgNode 'status')
    $resNode = Get-JsonProp $msgNode 'result'
    if ($resNode) {
        $artId = Get-JsonProp $resNode 'articleId'
        $artUrl = [string](Get-JsonProp $resNode 'articleUrl')
    }
    $errNode = Get-JsonProp $msgNode 'error'
    if ($errNode) {
        $errCode = [string](Get-JsonProp $errNode 'code')
        $errMsg = [string](Get-JsonProp $errNode 'msg')
    }
}

$stamp = $nowUtc.ToString('yyyy-MM-ddTHH:mm:00Z', [Globalization.CultureInfo]::InvariantCulture)

if ($artId -and ($msgStatus -eq '200' -or $res.http -eq 200)) {
    # ---- 성공: state 저장
    $published += $itemId
    $history += [ordered]@{
        id = $itemId
        cafe_slug = $cafeSlug
        clubid = $clubid
        menuid = $menuId
        subject = $subject
        article_id = $artId
        article_url = $artUrl
        published_at_utc = $stamp
        result = 'success'
    }
    $stOut = [ordered]@{
        schema = 'naver-cafe-official-state/v1'
        updated_at_utc = (Get-UtcNowText)
        published_ids = @($published)
        uncertain_ids = @($uncertain)
        last_published_at_utc = $stamp
        last_article_id = $artId
        last_article_url = $artUrl
        last_error = $null
        last_error_at_utc = $null
        history = @($history)
    }
    try { Write-JsonFile -Path $StatePath -Object $stOut } catch {
        Write-Log ('경고: 발행은 성공했으나 state.json 저장 실패 — {0}' -f $_.Exception.Message) 'ERROR'
        exit 7
    }
    Write-Log ('발행 완료! [{0}] {1}' -f $itemId, $subject) 'OK'
    Write-Log ('  articleId={0} · {1}' -f $artId, $artUrl) 'OK'
    Write-Log ('  남은 글 {0}편 · 다음 발행 가능 시각(UTC) {1}' -f ($remaining.Count - 1), $stamp) 'OK'
    exit 0
}

if ($res.no_response) {
    # ---- 응답 없음: 결과 불확실 → 중복 게시 방지를 위해 건너뜀 처리
    $uncertain += $itemId
    $history += [ordered]@{
        id = $itemId
        cafe_slug = $cafeSlug
        clubid = $clubid
        menuid = $menuId
        subject = $subject
        result = 'unknown_no_response'
        error = [string]$res.error
        at_utc = $stamp
    }
    $stOut = [ordered]@{
        schema = 'naver-cafe-official-state/v1'
        updated_at_utc = (Get-UtcNowText)
        published_ids = @($published)
        uncertain_ids = @($uncertain)
        last_published_at_utc = $lastPublished
        last_article_id = $lastArticleId
        last_article_url = $lastArticleUrl
        last_error = ('no_response: ' + [string]$res.error)
        last_error_at_utc = (Get-UtcNowText)
        history = @($history)
    }
    try { Write-JsonFile -Path $StatePath -Object $stOut } catch {}
    Write-Log ('발행 결과 확인 불가(응답 없음): {0}' -f $res.error) 'ERROR'
    Write-Log ('  중복 게시 방지를 위해 [{0}]를 uncertain_ids에 기록하고 다음 실행에서 건너뜁니다.' -f $itemId) 'ERROR'
    Write-Log '  카페에서 직접 확인한 뒤, 필요하면 C:\naver-oauth\state.json 의 uncertain_ids 에서 그 id를 빼면 다시 시도합니다.' 'ERROR'
    exit 6
}

# ---- 응답을 받았지만 실패
$detail = 'HTTP ' + $res.http + ' · message.status=' + $msgStatus + ' · code=' + $errCode + ' · msg=' + $errMsg
Write-Log ('발행 실패 [{0}] {1}' -f $itemId, $detail) 'ERROR'
try {
    $stOut = [ordered]@{
        schema = 'naver-cafe-official-state/v1'
        updated_at_utc = (Get-UtcNowText)
        published_ids = @($published)
        uncertain_ids = @($uncertain)
        last_published_at_utc = $lastPublished
        last_article_id = $lastArticleId
        last_article_url = $lastArticleUrl
        last_error = $detail
        last_error_at_utc = (Get-UtcNowText)
        history = @($history)
    }
    Write-JsonFile -Path $StatePath -Object $stOut
} catch {}

if ($res.http -eq 401 -or $errCode -eq '024') {
    Write-Log '토큰이 만료되었거나 무효입니다. 토큰 갱신용 Client ID/Secret을 확인해 주세요.' 'ERROR'
    Write-Log ('  방법 1) {0} 파일에 {{ "client_id": "20자", "client_secret": "10자" }} 저장' -f $ClientPath) 'ERROR'
    Write-Log '  방법 2) 사용자 환경변수 NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 설정' 'ERROR'
    Write-Log '  둘 다 없거나 갱신이 계속 실패하면 OAuth 승인을 다시 받아야 합니다.' 'ERROR'
    exit 3
}
exit 5
