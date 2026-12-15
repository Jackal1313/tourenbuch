<#
.SYNOPSIS
  Sichert die Tourenbuch-Datenbank (Supabase oder lokal) als pg_dump im Custom-Format.

.DESCRIPTION
  Liest DATABASE_URL_MIGRATE (Fallback DATABASE_URL) aus einer Env-Datei. Fuer Supabase ist das der
  Session-Pooler (Port 5432, Benutzer postgres.<projekt-ref>); die Direktverbindung ist nur per IPv6 erreichbar.
  Gesichert werden nur die eigenen Schemas (Standard: public + drizzle); Supabase-interne Schemas
  (auth, storage, realtime, extensions, ...) bleiben aussen vor. Ohne Eigentuemer/Rechte (--no-owner --no-privileges),
  damit der Restore auf einem anderen Server ohne Supabase-Rollen klappt.
  Ist pg_dump nicht installiert, wird ein Docker-Container mit passendem Client verwendet.
  Zugangsdaten werden nie ausgegeben.

.EXAMPLE
  ./scripts/db-dump.ps1                                  # .env.supabase.local -> backups/tourenbuch-<datum>.dump
  ./scripts/db-dump.ps1 -EnvFile .env.local -OutDir D:\backups
#>
param(
  [string]$EnvFile = ".env.supabase.local",
  [string]$OutDir = "backups",
  [string[]]$Schema = @("public", "drizzle"),
  # Der Client muss mindestens so neu sein wie der Server (Supabase aktuell Postgres 15 oder 17).
  [string]$Image = "postgis/postgis:17-3.5",
  [switch]$ForceDocker
)

. (Join-Path $PSScriptRoot "_db-common.ps1")

$vars = Read-EnvFile $EnvFile
$url = Get-DbUrl $vars
Initialize-PgClient -Image $Image -ForceDocker $ForceDocker.IsPresent

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$outAbs = (Resolve-Path -LiteralPath $OutDir).Path
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$name = "tourenbuch-$stamp.dump"

Write-Host "Quelle:  $(Get-DbLabel $url)"
Write-Host "Schemas: $($Schema -join ', ')"
Write-Host "Ziel:    $(Join-Path $outAbs $name)"

$pgArgs = @("--dbname={URL}", "--format=custom", "--no-owner", "--no-privileges", "--verbose")
foreach ($s in $Schema) { $pgArgs += "--schema=$s" }
if ($script:UseDocker) {
  $pgArgs += "--file=/out/$name"
  Invoke-PgTool -Tool "pg_dump" -ToolArgs $pgArgs -Url $url -Image $Image -Mounts @("${outAbs}:/out") | Out-Null
} else {
  $pgArgs += "--file=$(Join-Path $outAbs $name)"
  Invoke-PgTool -Tool "pg_dump" -ToolArgs $pgArgs -Url $url -Image $Image | Out-Null
}

$file = Join-Path $outAbs $name
if (-not (Test-Path -LiteralPath $file) -or (Get-Item -LiteralPath $file).Length -lt 1024) {
  throw "Dump fehlt oder ist verdaechtig klein: $file"
}
Write-Host ("Dump fertig: {0} ({1:N1} MB)" -f $name, ((Get-Item -LiteralPath $file).Length / 1MB))

# Zeilenzahlen der Quelle zum spaeteren Vergleich nach dem Restore
$counts = Get-RowCounts -Url $url -Image $Image
$countsFile = Join-Path $outAbs "tourenbuch-$stamp.counts.tsv"
$counts | Set-Content -LiteralPath $countsFile -Encoding utf8
Write-Host "Zeilenzahlen: $countsFile"
$counts | ForEach-Object { Write-Host "  $_" }
