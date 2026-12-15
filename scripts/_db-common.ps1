# Gemeinsame Hilfsfunktionen fuer db-dump.ps1 / db-restore.ps1 (per Dot-Sourcing eingebunden).
# Gibt nie Zugangsdaten aus: Verbindungs-URLs werden nur ueber Umgebungsvariablen an die Tools gereicht.

$ErrorActionPreference = "Stop"

function Read-EnvFile([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { throw "Env-Datei nicht gefunden: $Path" }
  $vars = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
      $v = $Matches[2]
      if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) {
        $v = $v.Substring(1, $v.Length - 2)
      }
      $vars[$Matches[1]] = $v
    }
  }
  return $vars
}

# Bevorzugt DATABASE_URL_MIGRATE (Session-Pooler / Direktverbindung), sonst DATABASE_URL.
function Get-DbUrl([hashtable]$Vars) {
  $url = $Vars["DATABASE_URL_MIGRATE"]
  if (-not $url) { $url = $Vars["DATABASE_URL"] }
  if (-not $url) { throw "Weder DATABASE_URL_MIGRATE noch DATABASE_URL in der Env-Datei gesetzt." }
  if ($url -notmatch '^postgres(ql)?://') { throw "Die Datenbank-URL muss mit postgres:// beginnen." }
  return $url
}

# Nur Host/Port/Datenbank fuer Log-Ausgaben (ohne Benutzer und Passwort).
function Get-DbLabel([string]$Url) {
  if ($Url -match '^postgres(?:ql)?://(?:[^@/]*@)?([^/:?]+)(?::(\d+))?/([^?]*)') {
    $port = if ($Matches[2]) { $Matches[2] } else { "5432" }
    return "$($Matches[1]):$port/$($Matches[3])"
  }
  return "(unbekannt)"
}

function Test-LocalHost([string]$Url) {
  return ($Url -match '^postgres(?:ql)?://(?:[^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)')
}

# Fuehrt ein Postgres-Client-Tool (pg_dump, pg_restore, psql) aus: lokal, wenn installiert, sonst per Docker.
#   $ToolArgs: Argumente; "{URL}" wird durch die Verbindungs-URL ersetzt.
#   $Mounts:   Docker-Volumes ("host:container"), nur im Docker-Modus; Pfade in $ToolArgs muessen dann Container-Pfade sein.
# Im Docker-Modus wird die URL nur ueber die Umgebungsvariable TB_DB_URL in den Container gereicht
# (nicht in der Kommandozeile). Gibt die Standardausgabe des Tools zurueck.
function Invoke-PgTool {
  param(
    [string]$Tool,
    [string[]]$ToolArgs,
    [string]$Url,
    [string]$Image,
    [string[]]$Mounts = @()
  )
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"   # PS 5.1: stderr nativer Programme darf nicht zum Abbruch fuehren
  try {
    if ($script:UseDocker) {
      $dockerUrl = $Url
      if (Test-LocalHost $Url) {
        $dockerUrl = $Url -replace '(@|//)(localhost|127\.0\.0\.1|\[::1\])', '$1host.docker.internal'
      }
      $env:TB_DB_URL = $dockerUrl
      $parts = @($Tool)
      foreach ($a in $ToolArgs) {
        if ($a -match '\{URL\}') {
          $parts += '"' + ($a -replace '\{URL\}', '$TB_DB_URL') + '"'
        } else {
          $parts += "'" + ($a -replace "'", "'\''") + "'"
        }
      }
      $dargs = @("run", "--rm", "-e", "TB_DB_URL", "--add-host", "host.docker.internal:host-gateway")
      foreach ($m in $Mounts) { $dargs += @("-v", $m) }
      $dargs += @($Image, "sh", "-c", ($parts -join " "))
      $all = & docker @dargs 2>&1
    } else {
      $real = $ToolArgs | ForEach-Object { $_ -replace '\{URL\}', $Url }
      $all = & $Tool @real 2>&1
    }
    $code = $LASTEXITCODE
    $err = @($all | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { $_.ToString() })
    if ($code -ne 0) {
      $tail = ($err | Where-Object { $_ -notmatch '^pg_(dump|restore): (processing|reading|saving|creating|executing|finished|dropping|identifying|dumping|last built|connecting)' } | Select-Object -Last 15) -join "`n"
      throw "$Tool endete mit Exit-Code $code`n$tail"
    }
    $all | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }
  } finally {
    $ErrorActionPreference = $prevEap
    Remove-Item Env:\TB_DB_URL -ErrorAction SilentlyContinue
  }
}

function Initialize-PgClient([string]$Image, [bool]$ForceDocker) {
  $script:UseDocker = $ForceDocker -or -not (Get-Command pg_dump -ErrorAction SilentlyContinue)
  if ($script:UseDocker) {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
      throw "Weder pg_dump/pg_restore/psql noch docker gefunden. Eines von beiden installieren."
    }
    Write-Host "Postgres-Client: Docker-Image $Image"
  } else {
    Write-Host "Postgres-Client: lokal installiert ($((& pg_dump --version)))"
  }
}

$script:RowCountSql = @'
select table_schema || '.' || table_name as tabelle,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint as zeilen
from information_schema.tables
where table_schema in ('public', 'drizzle') and table_type = 'BASE TABLE' and table_name <> 'spatial_ref_sys'
order by 1
'@

# Zeilenzahlen je Tabelle (Vergleich Quelle <-> Ziel). Gibt Textzeilen zurueck.
function Get-RowCounts([string]$Url, [string]$Image) {
  $sql = ($script:RowCountSql -replace '\r?\n', ' ')
  $out = Invoke-PgTool -Tool "psql" -ToolArgs @("--dbname={URL}", "--no-psqlrc", "--tuples-only", "--no-align", "--field-separator", "`t", "--command", $sql) -Url $Url -Image $Image
  return $out
}
