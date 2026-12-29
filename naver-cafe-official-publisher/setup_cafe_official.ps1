<#
  네이버 카페 공식 API 자동 발행기 — PC 설치 스크립트 (2026-12-29 · v1.0)

  [원영님 PC · 관리자 PowerShell에서 1줄 복붙]
    [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-official-publisher/setup_cafe_official.ps1" -OutFile "$env:TEMP\setup_cafe_official.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe_official.ps1"

  하는 일
    1) GitHub(content-studio/naver-cafe-official-publisher)에서
       publish_cafe_official.ps1 · cafe_queue.json · install_summary.json · README.md 를
       C:\naver-cafe-official 에 내려받고 SHA256 일치 확인
    2) C:\naver-oauth\naver_token.json (기존 OAuth 토큰) 확인
       · 토큰 자동 갱신에 필요한 NAVER Client ID/Secret 이 없으면 한 번만 물어
         C:\naver-oauth\naver_client.json 에 저장 (이 PC 로컬에만 · 화면에 비밀값 안 보임)
    3) publish_cafe_official.ps1 -DryRun 으로 다음 발행 대상 미리보기 (POST 0건)
    4) -InstallTask 를 붙이면 Windows 작업 스케줄러 NaverCafeOfficialAuto
       (매일 09:30 · 14:00 · 18:30 = 270분 간격) 등록까지 진행
#>
[CmdletBinding()]
param(
    [string]$InstallDir = 'C:\naver-cafe-official',
    [string]$OAuthDir = 'C:\naver-oauth',
    [string]$RawBase = 'https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-official-publisher',
    [switch]$InstallTask,
    [switch]$NoPrompt
)

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

function Say {
    param([string]$m, [string]$c = 'Gray')
    Write-Host $m -ForegroundColor $c
}

Say '==============================================================' 'Cyan'
Say '  네이버 카페 공식 API 자동 발행기 설치 (C:\naver-cafe-official)' 'Cyan'
Say '==============================================================' 'Cyan'

# ---- [1/4] 파일 내려받기 ------------------------------------------------
Say "`n[1/4] 파일 내려받기 → $InstallDir"
if (-not (Test-Path -LiteralPath $InstallDir)) { New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null }

$files = @('publish_cafe_official.ps1', 'cafe_queue.json', 'install_summary.json', 'README.md')
foreach ($f in $files) {
    $dest = Join-Path $InstallDir $f
    $src = ($RawBase.TrimEnd('/')) + '/' + $f + '?t=' + (Get-Date -Format 'yyyyMMddHHmmss')
    $ok = $false
    for ($try = 1; $try -le 3; $try++) {
        try {
            Invoke-WebRequest -Uri $src -OutFile $dest -UseBasicParsing -TimeoutSec 60
            $ok = $true
            break
        } catch {
            Say ("  재시도 {0}/3 — {1}: {2}" -f $try, $f, $_.Exception.Message) 'Yellow'
            Start-Sleep -Seconds 2
        }
    }
    if (-not $ok) { Say ("  내려받기 실패: {0} ({1}/{2})" -f $f, $RawBase, $f) 'Red'; exit 1 }
    Say ("  OK  {0}  ({1} bytes)" -f $f, (Get-Item -LiteralPath $dest).Length) 'Green'
}

# ---- SHA256 확인 --------------------------------------------------------
try {
    $summary = Get-Content -Raw -Encoding UTF8 (Join-Path $InstallDir 'install_summary.json') | ConvertFrom-Json
    $hashes = $summary.file_hashes_sha256
    foreach ($name in @('publish_cafe_official.ps1', 'cafe_queue.json')) {
        $want = $null
        if ($hashes -and $hashes.PSObject.Properties[$name]) { $want = [string]$hashes.$name }
        if (-not $want) { continue }
        $got = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $InstallDir $name)).Hash.ToLower()
        if ($got -ne $want.ToLower()) {
            Say ("  SHA256 불일치: {0} (내려받은 파일 {1} ≠ install_summary {2})" -f $name, $got, $want) 'Red'
            exit 1
        }
        Say ("  SHA256 OK  {0}" -f $name) 'Green'
    }
} catch {
    Say ("  SHA256 확인 건너뜀: {0}" -f $_.Exception.Message) 'Yellow'
}

# ---- [2/4] 토큰 · 클라이언트 키 확인 -------------------------------------
Say "`n[2/4] OAuth 토큰 · 자동 갱신 키 확인"
$tokenPath = Join-Path $OAuthDir 'naver_token.json'
$clientPath = Join-Path $OAuthDir 'naver_client.json'
if (Test-Path -LiteralPath $tokenPath) {
    Say ("  토큰 파일 있음: {0}" -f $tokenPath) 'Green'
} else {
    Say ("  토큰 파일 없음: {0}" -f $tokenPath) 'Yellow'
    Say '  → 먼저 PC에서 OAuth 승인(naver_token.json 생성)이 필요합니다.' 'Yellow'
}

$hasCreds = $false
if ($env:NAVER_CLIENT_ID -and $env:NAVER_CLIENT_SECRET) { $hasCreds = $true }
elseif (Test-Path -LiteralPath $clientPath) { $hasCreds = $true }

if (-not $hasCreds -and -not $NoPrompt -and (Test-Path -LiteralPath $tokenPath)) {
    Say ''
    Say '  access_token 은 1시간이면 만료돼서 자동 발행 때마다 refresh_token 으로 갱신해야 합니다.' 'Yellow'
    Say '  그러려면 네이버 개발자센터 앱의 Client ID(20자)·Client Secret(10자)이 이 PC에 한 번만 있으면 됩니다.' 'Yellow'
    Say '  (입력한 값은 화면에 보이지 않고, 이 PC의 C:\naver-oauth\naver_client.json 에만 저장됩니다. 나중에 하려면 그냥 Enter)' 'Yellow'
    $cid = Read-Host '  NAVER Client ID (20자, 건너뛰려면 Enter)'
    if ($cid -and $cid.Trim()) {
        $cid = $cid.Trim()
        $secS = Read-Host '  NAVER Client Secret (10자, 화면 안 보임)' -AsSecureString
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secS)
        $csec = ([Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)).Trim()
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        if ($csec) {
            if ($cid.Length -ne 20) { Say ("  주의: Client ID 길이 {0}자 (정상 20자)" -f $cid.Length) 'Yellow' }
            if ($csec.Length -ne 10) { Say ("  주의: Client Secret 길이 {0}자 (정상 10자)" -f $csec.Length) 'Yellow' }
            if (-not (Test-Path -LiteralPath $OAuthDir)) { New-Item -ItemType Directory -Path $OAuthDir -Force | Out-Null }
            $cj = [ordered]@{ client_id = $cid; client_secret = $csec; saved_at = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss') }
            [IO.File]::WriteAllText($clientPath, ($cj | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
            try { & icacls $clientPath /inheritance:r /grant:r ("{0}:(F)" -f $env:USERNAME) | Out-Null } catch {}
            Say ("  저장 완료(이 PC 로컬에만): {0}" -f $clientPath) 'Green'
        }
    } else {
        Say '  건너뜀 — 나중에 C:\naver-oauth\naver_client.json 또는 환경변수 NAVER_CLIENT_ID/NAVER_CLIENT_SECRET 로 넣으면 됩니다.' 'Yellow'
    }
} elseif ($hasCreds) {
    Say '  자동 갱신 키 있음 (환경변수 또는 naver_client.json)' 'Green'
}

# ---- [3/4] DRY-RUN ------------------------------------------------------
Say "`n[3/4] DRY-RUN 미리보기 (실제 POST 호출 0건)"
$pub = Join-Path $InstallDir 'publish_cafe_official.ps1'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pub -DryRun -OAuthDir $OAuthDir
$dryCode = $LASTEXITCODE
Say ("  (dry-run 종료 코드 {0} · 0이면 정상)" -f $dryCode) 'Gray'

# ---- [4/4] 작업 스케줄러 (선택) -----------------------------------------
Say "`n[4/4] 자동 실행 등록"
if ($InstallTask) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pub -InstallTask -OAuthDir $OAuthDir
    Say ("  (InstallTask 종료 코드 {0})" -f $LASTEXITCODE) 'Gray'
} else {
    Say '  아직 등록하지 않았습니다. 아래 [자동 켜기] 명령을 실행하면 매일 09:30·14:00·18:30 에 1건씩 자동 발행합니다.' 'Yellow'
}

# ---- 안내 ---------------------------------------------------------------
Say "`n==============================================================" 'Cyan'
Say '  설치 완료! 이제 아래 명령을 필요할 때 복붙하세요.' 'Cyan'
Say '==============================================================' 'Cyan'
Say ''
Say '  # 미리보기 (발행 안 함 · 언제든 안전)' 'White'
Say '  powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -DryRun' 'Green'
Say ''
Say '  # 자동 발행 켜기 (매일 09:30 · 14:00 · 18:30 · 1회 1건 · 최소 270분 간격)' 'White'
Say '  powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -InstallTask' 'Green'
Say ''
Say '  # 잠시 멈추기 / 다시 시작' 'White'
Say '  New-Item -ItemType File -Path C:\naver-oauth\STOP -Force' 'Green'
Say '  Remove-Item C:\naver-oauth\STOP' 'Green'
Say ''
Say '  # 자동 발행 끄기 (스케줄러 해제)' 'White'
Say '  powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -UninstallTask' 'Green'
Say ''
Say '  # 지금 바로 1건 발행해 보기 (스케줄러 없이)' 'White'
Say '  powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1' 'Green'
Say ''
Say '  · 상태/기록: C:\naver-oauth\state.json  ·  로그: C:\naver-cafe-official\logs\publish_YYYYMMDD.log' 'Gray'
Say '  · 토큰·키는 이 PC(C:\naver-oauth\)에만 있고 화면·로그에 찍히지 않습니다.' 'Gray'
