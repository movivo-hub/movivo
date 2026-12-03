[CmdletBinding()]
param(
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$RepoRoot   = Split-Path -Parent $PSScriptRoot
$SecretsDir = Join-Path (Join-Path $RepoRoot 'secrets') 'desenvolvimento'

function New-RandomToken {
  param([int]$Length = 40)

  $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  $sb = New-Object System.Text.StringBuilder
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $buffer = New-Object 'byte[]' 256
    $i = $buffer.Length
    while ($sb.Length -lt $Length) {
      if ($i -ge $buffer.Length) {
        $rng.GetBytes($buffer)
        $i = 0
      }
      $b = $buffer[$i]
      $i++
      if ($b -lt 248) {
        [void]$sb.Append($alphabet[$b % 62])
      }
    }
  }
  finally {
    $rng.Dispose()
  }
  return $sb.ToString()
}

function Write-RawFile {
  param([string]$Path, [string]$Content)

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

function Write-Secret {
  param([string]$Name, [string]$Value)

  $path = Join-Path $SecretsDir $Name
  if ((Test-Path -LiteralPath $path) -and (-not $Force)) {
    Write-Output ("  = {0} (mantido, use -Force para rotacionar)" -f $Name)
    return
  }
  Write-RawFile -Path $path -Content $Value
  Write-Output ("  + {0} ({1} bytes)" -f $Name, $Value.Length)
}

if (-not (Test-Path -LiteralPath $SecretsDir)) {
  New-Item -ItemType Directory -Path $SecretsDir | Out-Null
}

Write-Output ("MOVIVO - gerando Docker Secrets locais em: {0}" -f $SecretsDir)
if ($Force) {
  Write-Output '  (modo -Force: TODOS os secrets serao rotacionados)'
}

Write-Secret -Name 'postgres_superuser_password' -Value (New-RandomToken 40)
Write-Secret -Name 'postgres_app_password'       -Value (New-RandomToken 40)
Write-Secret -Name 'postgres_migrator_password'  -Value (New-RandomToken 40)
Write-Secret -Name 'redis_password'              -Value (New-RandomToken 48)
Write-Secret -Name 'pgcrypto_key'                -Value (New-RandomToken 64)
Write-Secret -Name 'evolution_postgres_password' -Value (New-RandomToken 40)
Write-Secret -Name 'evolution_api_key'           -Value (New-RandomToken 40)
Write-Secret -Name 'evolution_webhook_token'     -Value (New-RandomToken 48)
Write-Secret -Name 'asaas_webhook_secret'        -Value (New-RandomToken 48)

$jwtPriv = Join-Path $SecretsDir 'jwt_private_key'
$jwtPub  = Join-Path $SecretsDir 'jwt_public_key'
if ((Test-Path -LiteralPath $jwtPriv) -and (Test-Path -LiteralPath $jwtPub) -and (-not $Force)) {
  Write-Output '  = jwt_private_key/jwt_public_key (mantidos, use -Force para rotacionar)'
} else {
  $openssl = Get-Command openssl -ErrorAction SilentlyContinue
  if (-not $openssl) {
    Write-Output 'ERRO: openssl nao encontrado. Instale o Git for Windows (traz openssl) ou gere o par RS256 manualmente em secrets/desenvolvimento/jwt_private_key e jwt_public_key.'
    exit 1
  }
  & openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out $jwtPriv 2>$null
  & openssl pkey -in $jwtPriv -pubout -out $jwtPub 2>$null
  Write-Output '  + jwt_private_key + jwt_public_key (RS256, 2048 bits)'
}

$appUser = if ($env:POSTGRES_APP_USER) { $env:POSTGRES_APP_USER } else { 'movivo_app' }
$migratorUser = if ($env:POSTGRES_MIGRATOR_USER) { $env:POSTGRES_MIGRATOR_USER } else { 'movivo_migrator' }

$appPwd      = [System.IO.File]::ReadAllText((Join-Path $SecretsDir 'postgres_app_password'))
$migratorPwd = [System.IO.File]::ReadAllText((Join-Path $SecretsDir 'postgres_migrator_password'))

$userlist = '"{0}" "{1}"{4}"{2}" "{3}"{4}' -f $appUser, $appPwd, $migratorUser, $migratorPwd, "`n"
Write-RawFile -Path (Join-Path $SecretsDir 'pgbouncer_userlist.txt') -Content $userlist
Write-Output ("  + pgbouncer_userlist.txt ({0}, {1})" -f $appUser, $migratorUser)

$git = Get-Command git -ErrorAction SilentlyContinue
if ($git) {
  Push-Location $RepoRoot
  try {
    $tracked = & git ls-files --cached --others --exclude-standard -- secrets/
    $leaked = @($tracked | Where-Object { $_ -and $_ -notmatch '^secrets/(README\.md|\.gitkeep)$' })
    if ($leaked.Count -gt 0) {
      Write-Output 'ERRO CRITICO: arquivo de secret visivel para o Git:'
      $leaked | ForEach-Object { Write-Output ("  {0}" -f $_) }
      exit 1
    }
    Write-Output '  OK verificacao: nenhum secret visivel para o Git'
  }
  finally {
    Pop-Location
  }
}

$missingExternal = @('asaas_api_key', 'openai_api_key', 'deepseek_api_key', 'anthropic_api_key', 'groq_api_key') | Where-Object {
  $path = Join-Path $SecretsDir $_
  (-not (Test-Path -LiteralPath $path)) -or ((Get-Item -LiteralPath $path).Length -eq 0)
}
if ($missingExternal) {
  Write-Output ("  ! chaves de terceiros ainda ausentes em secrets/desenvolvimento/: {0}" -f ($missingExternal -join ' '))
  Write-Output "    (cole cada valor no arquivo de mesmo nome; o 'docker compose up' so sobe com todos)"
}

Write-Output ''
Write-Output 'Pronto. Proximos passos:'
Write-Output '  1. copy .env.example .env                       (raiz, perfil do Docker Compose)'
Write-Output '  2. pnpm run infra:up                            (sobe dados + migracao + API + web em Docker)'
Write-Output '  3. (opcional) copy apps\api\.env.example apps\api\.env e apps\web\.env.example'
Write-Output '     apps\web\.env.local: so para rodar API/web no host com hot reload (pnpm dev)'
Write-Output ''
Write-Output 'Nunca imprima, cole em chat/issue nem commite o conteudo de secrets/.'
