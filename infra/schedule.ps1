# Registriert (oder entfernt mit -Remove) geplante Windows-Aufgaben für Backup (täglich) und Monitoring
# (alle 15 Minuten). Läuft als aktueller Benutzer, nur wenn angemeldet; Docker Desktop muss laufen.
#   powershell -NoProfile -File infra/schedule.ps1            # einrichten
#   powershell -NoProfile -File infra/schedule.ps1 -Remove    # entfernen
param([switch]$Remove, [string]$BackupTime = "03:00")
$repo = Split-Path -Parent $PSScriptRoot
$bun = (Get-Command bun -ErrorAction Stop).Source
$tasks = @(
  @{ Name = "gng-backup"; Script = "backup";  Trigger = New-ScheduledTaskTrigger -Daily -At $BackupTime },
  @{ Name = "gng-monitor"; Script = "monitor"; Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 15) }
)
foreach ($t in $tasks) {
  if ($Remove) {
    Unregister-ScheduledTask -TaskName $t.Name -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "entfernt: $($t.Name)"
    continue
  }
  $action = New-ScheduledTaskAction -Execute $bun -Argument "run $($t.Script)" -WorkingDirectory $repo
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
  Register-ScheduledTask -TaskName $t.Name -Action $action -Trigger $t.Trigger -Settings $settings -Force | Out-Null
  Write-Host "eingerichtet: $($t.Name) ($($t.Script))"
}
