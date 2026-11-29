# Beendet die lokalen Dev-Prozesse (api :3000, web :5173, worker, concurrently) dieses Repos.
# Docker (Postgres/RustFS/Mailpit) bleibt laufen; dafür: bun run infra:down
$procs = Get-CimInstance Win32_Process | Where-Object {
  $_.CommandLine -match 'goodnotes-generator|eigenhand|apps/(api|worker)/src|concurrently' -and $_.Name -match '^(bun|node)\.exe$'
}
foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host "Dev-Prozesse beendet: $($procs.Count)"
