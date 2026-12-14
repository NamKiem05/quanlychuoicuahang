# Installs (or updates) the Windows scheduled task that backs up production every night.
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\register-backup-task.ps1 [-At 22:00]
# The task runs scripts\backup-prod-nightly.ps1 as the current user while signed in to Windows.
# If the computer is off or asleep at that time, it runs as soon as possible afterwards.
# Remove it with: Unregister-ScheduledTask -TaskName 'GrowDesk nightly backup' -Confirm:$false
param([string]$At = '22:00')
$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot 'backup-prod-nightly.ps1'
if (-not (Test-Path $runner)) { throw "Missing $runner" }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$runner`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'GrowDesk nightly backup' -Description 'Backs up the GrowDesk production database and Storage to Documents\GrowDesk-backups (keeps 14).' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Get-ScheduledTask -TaskName 'GrowDesk nightly backup' | Get-ScheduledTaskInfo | Select-Object TaskName, NextRunTime | Format-List
