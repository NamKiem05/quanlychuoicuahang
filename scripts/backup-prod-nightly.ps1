# Nightly production backup, started by the Windows scheduled task "GrowDesk nightly backup"
# (install it once with scripts/register-backup-task.ps1). Can also be run by hand:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-prod-nightly.ps1
# Starts Docker Desktop if it is not running (db dump needs it) and stops it again afterwards,
# runs scripts/backup-prod.sh in WSL keeping the 14 newest backups, records the result in
# Admin > Sao luu & khoi phuc, and writes a log to Documents\GrowDesk-backups\logs (kept 60 days).
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $env:USERPROFILE 'Documents\GrowDesk-backups\logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir ('backup-' + (Get-Date -Format 'yyyy-MM-dd_HHmm') + '.log')
function Write-Log([string]$text) { Add-Content -Path $log -Value ('[' + (Get-Date -Format 'HH:mm:ss') + '] ' + $text) -Encoding UTF8 }
# Native commands: PowerShell 5.1 turns their stderr into errors, so run them with errors only reported.
function Invoke-Quiet([string[]]$arguments) {
  $previous = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $docker @arguments 2>&1 | Out-Null; return $LASTEXITCODE } catch { return 1 } finally { $ErrorActionPreference = $previous }
}
function Test-Docker { return ((Invoke-Quiet @('info')) -eq 0) }

$docker = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
$startedDocker = $false
$exitCode = 1
try {
  if (-not (Test-Path $docker)) { throw 'Docker Desktop is not installed.' }
  if (-not (Test-Docker)) {
    Write-Log 'Docker Desktop is not running: starting it.'
    [void](Invoke-Quiet @('desktop', 'start', '--detach'))
    $startedDocker = $true
    $deadline = (Get-Date).AddMinutes(5)
    while (-not (Test-Docker)) {
      if ((Get-Date) -gt $deadline) { throw 'Docker Desktop did not start within 5 minutes.' }
      Start-Sleep -Seconds 5
    }
    Write-Log 'Docker Desktop is ready.'
  }

  $wslRepo = (wsl.exe -d Ubuntu -- wslpath -a ($repo -replace '\\', '/')).Trim()
  $wslLog = (wsl.exe -d Ubuntu -- wslpath -a ($log -replace '\\', '/')).Trim()
  Write-Log 'Running scripts/backup-prod.sh'
  $ErrorActionPreference = 'Continue'
  wsl.exe -d Ubuntu -- bash -c "cd '$wslRepo' && KEEP=14 RECORD_RESULT=1 bash scripts/backup-prod.sh >> '$wslLog' 2>&1"
  $exitCode = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($exitCode -eq 0) { Write-Log 'Backup finished.' } else { Write-Log "Backup FAILED (exit code $exitCode)." }
}
catch {
  Write-Log ('Backup FAILED: ' + $_.Exception.Message)
  $exitCode = 1
}
finally {
  if ($startedDocker) {
    Write-Log 'Stopping Docker Desktop again.'
    if ((Invoke-Quiet @('desktop', 'stop', '--timeout', '120')) -ne 0) { Write-Log 'Could not stop Docker Desktop.' }
  }
  Get-ChildItem -Path $logDir -Filter 'backup-*.log' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-60) } | Remove-Item -Force -ErrorAction SilentlyContinue
}
exit $exitCode
