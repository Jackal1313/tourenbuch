<#
.SYNOPSIS
  Spielt einen mit db-dump.ps1 erzeugten Dump in eine (leere) PostGIS-Datenbank ein, z. B. auf dem Homeserver.

.DESCRIPTION
  Liest DATABASE_URL_MIGRATE (Fallback DATABASE_URL) des ZIELS aus einer Env-Datei und
    1. legt die Extension postgis an (falls nicht vorhanden),
    2. stellt den Dump mit pg_restore wieder her (--no-owner --no-privileges),
    3. gibt die Zeilenzahlen je Tabelle aus (Vergleich mit <dump>.counts.tsv der Quelle, falls vorhanden).
  Das Ziel muss leer sein (keine Migrationen vorher ausfuehren!). Mit -Clean werden vorhandene Objekte vorher
  entfernt (DROP ... IF EXISTS) - das loescht Daten im Ziel und verlangt -Confirm.
  Zugangsdaten werden nie ausgegeben.

.EXAMPLE
  ./scripts/db-restore.ps1 -EnvFile .env.homeserver.local                    # neuester Dump aus backups/
  ./scripts/db-restore.ps1 -EnvFile .env.homeserver.local -DumpFile backups\tourenbuch-20261215-120000.dump
#>
param(
  [string]$EnvFile = ".env.homeserver.local",
  [string]$DumpFile = "",
  [string]$DumpDir = "backups",
  [string]$Image = "postgis/postgis:17-3.5",
  # Schema der PostGIS-Extension im Ziel. Nur "extensions" setzen, wenn der Dump Spalten als extensions.geography(...)
  # fuehrt (PostGIS in Supabase ueber das Dashboard aktiviert); dann wird auch der search_path der Datenbank erweitert.
  [string]$PostgisSchema = "public",
  [switch]$Clean,
  [switch]$Confirm,
  [switch]$ForceDocker
)

. (Join-Path $PSScriptRoot "_db-common.ps1")

$vars = Read-EnvFile $EnvFile
$url = Get-DbUrl $vars
Initialize-PgClient -Image $Image -ForceDocker $ForceDocker.IsPresent

if (-not $DumpFile) {
  $latest = Get-ChildItem -LiteralPath $DumpDir -Filter "tourenbuch-*.dump" -ErrorAction Stop |
    Sort-Object Name -Descending | Select-Object -First 1
  if (-not $latest) { throw "Kein Dump in $DumpDir gefunden." }
  $DumpFile = $latest.FullName
}
$dumpAbs = (Resolve-Path -LiteralPath $DumpFile).Path
$dumpDir = Split-Path -Parent $dumpAbs
$dumpName = Split-Path -Leaf $dumpAbs

Write-Host "Ziel:  $(Get-DbLabel $url)"
Write-Host "Dump:  $dumpAbs"
if ($Clean -and -not $Confirm) { throw "-Clean loescht Objekte im Ziel. Mit -Confirm ausdruecklich bestaetigen." }

# 1. PostGIS im Ziel (der Dump selbst legt die Extension nicht an)
if ($PostgisSchema -notmatch '^[a-z_][a-z0-9_]*$') { throw "Ungueltiger Schema-Name: $PostgisSchema" }
$extSql = "CREATE EXTENSION IF NOT EXISTS postgis"
if ($PostgisSchema -ne "public") {
  $extSql = "CREATE SCHEMA IF NOT EXISTS $PostgisSchema; CREATE EXTENSION IF NOT EXISTS postgis SCHEMA $PostgisSchema; " +
    "DO `$`$ BEGIN EXECUTE format('ALTER DATABASE %I SET search_path = public, $PostgisSchema', current_database()); END `$`$;"
}
Invoke-PgTool -Tool "psql" -Url $url -Image $Image -ToolArgs @(
  "--dbname={URL}", "--no-psqlrc", "--quiet", "--set", "ON_ERROR_STOP=1", "--command", $extSql
) | Out-Null

# 2. Restore. Inhaltsverzeichnis filtern: "CREATE SCHEMA public" scheitert im Ziel (Schema existiert schon).
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("tb-restore-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $listArgs = @("--list")
  if ($script:UseDocker) { $listArgs += "/in/$dumpName" } else { $listArgs += $dumpAbs }
  $toc = Invoke-PgTool -Tool "pg_restore" -ToolArgs $listArgs -Url $url -Image $Image -Mounts @("${dumpDir}:/in:ro")
  $toc = @($toc | Where-Object { $_ -notmatch '^\d+; \d+ \d+ (SCHEMA - public |COMMENT - SCHEMA public )' })
  $toc | Set-Content -LiteralPath (Join-Path $tmp "restore.list") -Encoding ascii

  $pgArgs = @("--dbname={URL}", "--no-owner", "--no-privileges", "--exit-on-error", "--verbose")
  if ($Clean) { $pgArgs += @("--clean", "--if-exists") }
  if ($script:UseDocker) {
    $pgArgs += @("--use-list=/toc/restore.list", "/in/$dumpName")
    Invoke-PgTool -Tool "pg_restore" -ToolArgs $pgArgs -Url $url -Image $Image -Mounts @("${dumpDir}:/in:ro", "${tmp}:/toc:ro") | Out-Null
  } else {
    $pgArgs += @("--use-list=$(Join-Path $tmp 'restore.list')", $dumpAbs)
    Invoke-PgTool -Tool "pg_restore" -ToolArgs $pgArgs -Url $url -Image $Image | Out-Null
  }
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host "Restore abgeschlossen."

# 3. Zeilenzahlen
$counts = @(Get-RowCounts -Url $url -Image $Image)
Write-Host "Zeilenzahlen im Ziel:"
$counts | ForEach-Object { Write-Host "  $_" }

$countsFile = [System.IO.Path]::ChangeExtension($dumpAbs, "counts.tsv")
if (Test-Path -LiteralPath $countsFile) {
  $expected = @(Get-Content -LiteralPath $countsFile)
  $diff = Compare-Object -ReferenceObject $expected -DifferenceObject $counts
  if ($diff) {
    Write-Warning "Zeilenzahlen weichen von der Quelle ab:"
    $diff | ForEach-Object { Write-Warning "  $($_.SideIndicator) $($_.InputObject)  (<= Quelle, => Ziel)" }
    exit 2
  }
  Write-Host "Zeilenzahlen stimmen mit der Quelle ueberein." -ForegroundColor Green
} else {
  Write-Host "Keine Vergleichsdatei ($([System.IO.Path]::GetFileName($countsFile))) - Zeilenzahlen bitte manuell pruefen."
}
