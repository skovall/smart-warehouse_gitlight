$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Open PowerShell as Administrator and run this script again.'
}
$ruleName = 'SmartWarehouse-Local-WiFi-8000'
if (-not (Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name $ruleName -DisplayName 'Smart Warehouse local network TCP 8000' `
        -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000 `
        -Profile Private -RemoteAddress LocalSubnet | Out-Null
}
Write-Host 'Allowed TCP 8000 only for the local subnet on Private networks.'
