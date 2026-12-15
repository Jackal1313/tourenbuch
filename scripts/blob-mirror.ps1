<#
.SYNOPSIS
  Kopiert den Blob-Bucket (GPX/Fotos) von einer S3-API in eine andere, z. B. Supabase Storage -> MinIO (rclone).

.DESCRIPTION
  Liest die S3_*-Variablen (S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY) aus je einer Env-Datei
  fuer Quelle und Ziel und startet rclone (lokal installiert, sonst Docker-Image rclone/rclone). Die Zugangsdaten gehen nur
  ueber Umgebungsvariablen an rclone, nie in die Kommandozeile oder die Ausgabe.
  Schluessel-Schema (lib/storage/keys.ts): tours/<tourId>/track.gpx.gz und tours/<tourId>/photos/<photoId>.
  Die Schluessel bleiben unveraendert; es gibt keine DB-Anpassung.

  Modi:
    copy   (Standard) kopiert neue/geaenderte Objekte, loescht im Ziel nichts - beliebig oft wiederholbar
    sync   Ziel exakt wie Quelle (loescht im Ziel Ueberzaehliges) - nur fuer den letzten Lauf im Wartungsfenster
    check  vergleicht Quelle und Ziel (Dateien und Groessen), aendert nichts

.EXAMPLE
  ./scripts/blob-mirror.ps1 -SrcEnv .env.supabase.local -DstEnv .env.homeserver.local -DryRun
  ./scripts/blob-mirror.ps1 -SrcEnv .env.supabase.local -DstEnv .env.homeserver.local
  ./scripts/blob-mirror.ps1 -SrcEnv .env.supabase.local -DstEnv .env.homeserver.local -Mode check
  # Ziel (MinIO) nur im Docker-Netzwerk des Stacks erreichbar (auf dem Homeserver):
  ./scripts/blob-mirror.ps1 ... -DockerNetwork tourenbuch_default
#>
param(
  [Parameter(Mandatory = $true)][string]$SrcEnv,
  [Parameter(Mandatory = $true)][string]$DstEnv,
  [ValidateSet("copy", "sync", "check")][string]$Mode = "copy",
  [switch]$DryRun,
  [string]$DockerNetwork = "",
  [string]$Image = "rclone/rclone:latest",
  [switch]$ForceDocker
)

. (Join-Path $PSScriptRoot "_db-common.ps1")   # Read-EnvFile

function Get-S3Remote([string]$Name, [string]$File, [bool]$Docker) {
  $v = Read-EnvFile $File
  foreach ($k in "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY") {
    if (-not $v[$k]) { throw "$k fehlt in $File" }
  }
  $endpoint = $v["S3_ENDPOINT"]
  if ($Docker -and $endpoint) { $endpoint = $endpoint -replace '//(localhost|127\.0\.0\.1)', '//host.docker.internal' }
  $p = "RCLONE_CONFIG_${Name}_"
  Set-Item -Path "Env:${p}TYPE" -Value "s3"
  Set-Item -Path "Env:${p}PROVIDER" -Value "Other"
  Set-Item -Path "Env:${p}ACCESS_KEY_ID" -Value $v["S3_ACCESS_KEY_ID"]
  Set-Item -Path "Env:${p}SECRET_ACCESS_KEY" -Value $v["S3_SECRET_ACCESS_KEY"]
  Set-Item -Path "Env:${p}REGION" -Value $(if ($v["S3_REGION"]) { $v["S3_REGION"] } else { "us-east-1" })
  if ($endpoint) { Set-Item -Path "Env:${p}ENDPOINT" -Value $endpoint }
  Set-Item -Path "Env:${p}FORCE_PATH_STYLE" -Value $(if ($v["S3_FORCE_PATH_STYLE"] -in @("true", "1")) { "true" } else { "false" })
  Set-Item -Path "Env:${p}NO_CHECK_BUCKET" -Value "true"   # Bucket wird nicht angelegt (Supabase: Dashboard, MinIO: minio-init)
  return @{ Bucket = $v["S3_BUCKET"]; Vars = @("${p}TYPE", "${p}PROVIDER", "${p}ACCESS_KEY_ID", "${p}SECRET_ACCESS_KEY", "${p}REGION", "${p}ENDPOINT", "${p}FORCE_PATH_STYLE", "${p}NO_CHECK_BUCKET"); Endpoint = $endpoint }
}

$useDocker = $ForceDocker.IsPresent -or -not (Get-Command rclone -ErrorAction SilentlyContinue)
if ($useDocker -and -not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Weder rclone noch docker gefunden." }
$src = Get-S3Remote "SRC" $SrcEnv $useDocker
$dst = Get-S3Remote "DST" $DstEnv $useDocker

Write-Host "Quelle: $($src.Endpoint)  Bucket $($src.Bucket)"
Write-Host "Ziel:   $($dst.Endpoint)  Bucket $($dst.Bucket)"
Write-Host "Modus:  $Mode$(if ($DryRun) { ' (Trockenlauf)' })  Client: $(if ($useDocker) { $Image } else { 'rclone lokal' })"

$verb = switch ($Mode) { "copy" { "copy" } "sync" { "sync" } "check" { "check" } }
$rcArgs = @($verb, "SRC:$($src.Bucket)", "DST:$($dst.Bucket)", "--progress", "--stats-one-line", "--transfers", "8")
if ($Mode -eq "check") { $rcArgs += @("--size-only", "--one-way") }   # ETags sind bei Multipart-Uploads nicht vergleichbar
if ($DryRun -and $Mode -ne "check") { $rcArgs += "--dry-run" }

$all = $src.Vars + $dst.Vars | Where-Object { Test-Path "Env:$_" }
$prev = $ErrorActionPreference; $ErrorActionPreference = "Continue"
try {
  if ($useDocker) {
    $d = @("run", "--rm", "--add-host", "host.docker.internal:host-gateway")
    if ($DockerNetwork) { $d += @("--network", $DockerNetwork) }
    foreach ($n in $all) { $d += @("-e", $n) }
    & docker @d $Image @rcArgs
  } else {
    & rclone @rcArgs
  }
  $code = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $prev
  foreach ($n in $all) { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }
}
if ($code -ne 0) { Write-Error "rclone endete mit Exit-Code $code"; exit $code }
Write-Host "Fertig." -ForegroundColor Green
