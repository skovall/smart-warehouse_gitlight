$ErrorActionPreference = 'Stop'
Write-Host 'Phone and PC must use the same local network.'
try {
    $physical = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up')
    foreach ($adapter in $physical) {
        Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 |
            Where-Object { $_.IPAddress -notlike '169.254.*' } |
            ForEach-Object { Write-Host ('Phone URL: http://{0}:8000 ({1})' -f $_.IPAddress,$adapter.Name) }
    }
} catch { Write-Host 'Use ipconfig to find the IPv4 address of your Wi-Fi/Ethernet adapter.' }
Write-Host 'Desktop operator keeps using http://localhost:8000.'
