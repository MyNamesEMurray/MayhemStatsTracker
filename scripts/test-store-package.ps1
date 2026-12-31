# Installs the signed Store test package on a throwaway Windows machine and
# checks that it opens the match history already there, leaves it in place when
# uninstalled, and does the same for someone who never had the app. It deletes
# the app's data, so it refuses to run anywhere but CI.
$ErrorActionPreference = "Stop"
if (-not $env:CI) { throw "This deletes the app's data. CI only." }

$name = "MayhemStats.Tracker.Test"
$home_ = "$env:APPDATA\MayhemStats Tracker"
$old = "$env:APPDATA\mayhem-tracker"
$db = "$home_\data\matches.db"

function Check($what, $ok) {
  if (-not $ok) { throw "FAILED: $what" }
  Write-Host "ok: $what"
}
function Sql($sql) {
  $env:DB = $db; $env:SQL = $sql
  node -e "const d=new (require('node:sqlite').DatabaseSync)(process.env.DB);const s=d.prepare(process.env.SQL);if(/^select/i.test(process.env.SQL))console.log(Object.values(s.get()??{none:'none'})[0]);else s.run();d.close()"
  if ($LASTEXITCODE) { throw "sqlite failed" }
}
function StopApp {
  Get-Process "MayhemStats Tracker" -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 2
}
function StartStoreApp {
  $family = (Get-AppxPackage $name).PackageFamilyName
  Start-Process "shell:AppsFolder\$family!MayhemStatsTracker"
  Start-Sleep 15
  $procs = @(Get-Process "MayhemStats Tracker" -ErrorAction SilentlyContinue)
  Check "Store copy is running from WindowsApps" ($procs.Count -gt 0 -and $procs[0].Path -like "*\WindowsApps\*")
  Check "its window opened" (@($procs | Where-Object MainWindowTitle).Count -gt 0)
  $private = "$env:LOCALAPPDATA\Packages\$family\LocalCache\Roaming"
  Check "nothing went to a private AppData" (-not (Test-Path "$private\MayhemStats Tracker") -and -not (Test-Path "$private\mayhem-tracker"))
}

# A database made by the regular build, under the name old versions used
Start-Process "dist\win-unpacked\MayhemStats Tracker.exe"
Start-Sleep 15
StopApp
Check "regular build made a database" (Test-Path $db)
Sql "insert into settings(key,value) values('store_test','from the old app')"
Rename-Item $home_ $old

Add-AppxPackage dist\MayhemStats-Store.appx
StartStoreApp
Check "old folder was moved to the current name" ((Test-Path $db) -and -not (Test-Path $old))
StopApp
Check "old history is intact" ((Sql "select value from settings where key='store_test'") -eq "from the old app")
Get-AppxPackage $name | Remove-AppxPackage
Check "history survives an uninstall" ((Sql "select value from settings where key='store_test'") -eq "from the old app")

Remove-Item $home_ -Recurse -Force
Add-AppxPackage dist\MayhemStats-Store.appx
StartStoreApp
StopApp
Check "a new player's database is in the real AppData" (Test-Path $db)
Get-AppxPackage $name | Remove-AppxPackage
Check "and survives an uninstall" (Test-Path $db)
