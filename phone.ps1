$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
Set-Location $projectRoot
function Test-Jdk17([string]$folder) {
    if (-not $folder -or -not (Test-Path "$folder\bin\java.exe")) { return $false }
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = "$folder\bin\java.exe"
    $info.Arguments = '-version'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $process = New-Object Diagnostics.Process
    $process.StartInfo = $info
    [void]$process.Start()
    $version = $process.StandardOutput.ReadToEnd() + $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    $valid = $process.ExitCode -eq 0 -and $version -match 'version "17\.'
    $process.Dispose()
    return $valid
}
try {
    $sdk = $env:ANDROID_HOME
    if (-not $sdk) { $sdk = $env:ANDROID_SDK_ROOT }
    if (-not $sdk -or -not (Test-Path "$sdk\platform-tools\adb.exe")) { $sdk = "$env:LOCALAPPDATA\Android\Sdk" }
    if (-not (Test-Path "$sdk\platform-tools\adb.exe")) { $sdk = (Read-Host 'Android SDK folder (without quotes)').Trim('"') }
    if (-not (Test-Path "$sdk\platform-tools\adb.exe")) { throw 'Android SDK Platform-Tools not found.' }
    if (-not (Test-Path "$sdk\platforms\android-35\android.jar")) { throw 'Install Android SDK Platform 35 in Android Studio SDK Manager.' }
    $env:ANDROID_HOME = $sdk
    $env:ANDROID_SDK_ROOT = $sdk
    $candidates = @($env:JAVA_HOME, $env:JAVA17_HOME)
    foreach ($baseDir in @("$env:ProgramFiles\Eclipse Adoptium", "$env:LOCALAPPDATA\Programs\Eclipse Adoptium", "$env:ProgramFiles\Java")) {
        if (Test-Path $baseDir) { $candidates += @(Get-ChildItem $baseDir -Directory -Filter 'jdk-17*' | ForEach-Object FullName) }
    }
    $candidates += "$env:ProgramFiles\Android\Android Studio\jbr"
    $jdk = $null
    foreach ($candidate in $candidates) {
        if (-not $candidate -or -not (Test-Path "$candidate\bin\java.exe")) { continue }
        if (Test-Jdk17 $candidate) { $jdk = $candidate; break }
    }
    if (-not $jdk) {
        $candidate = (Read-Host 'JDK 17 folder (without quotes)').Trim('"')
        if (-not (Test-Path "$candidate\bin\java.exe")) { throw 'JDK 17 was not found.' }
        if (-not (Test-Jdk17 $candidate)) { throw 'This project needs JDK 17; selected Java has a different major version.' }
        $jdk = $candidate
    }
    $env:JAVA_HOME = $jdk
    Write-Host "Using JDK: $jdk"
    $sdkForJava = $sdk.Replace('\','/')
    [IO.File]::WriteAllText((Join-Path $projectRoot 'mobile\local.properties'), "sdk.dir=$sdkForJava`n", (New-Object Text.UTF8Encoding($false)))
    Set-Location "$projectRoot\mobile"
    & '.\gradlew.bat' assembleDebug
    if ($LASTEXITCODE -ne 0) { throw 'Android build failed. See the Gradle error above.' }
    $adb = "$sdk\platform-tools\adb.exe"
    $listing = @(& $adb devices)
    $listing | ForEach-Object { Write-Host $_ }
    if ($listing -match '\sunauthorized\s*$') { throw 'Unlock phone and allow USB debugging, then repeat phone.bat.' }
    $devices = @($listing | Where-Object { $_ -match '\sdevice\s*$' })
    if ($devices.Count -ne 1) { throw 'Connect exactly one authorized phone. Check USB debugging, cable and driver.' }
    & $adb install -r 'app\build\outputs\apk\debug\app-debug.apk'
    if ($LASTEXITCODE -ne 0) { throw 'APK installation failed. Check phone screen for an installation/verification prompt.' }
    & $adb reverse tcp:8000 tcp:8000
    if ($LASTEXITCODE -ne 0) { throw 'Could not set USB forwarding.' }
    Write-Host 'Success. Open Smart Warehouse. USB URL: http://127.0.0.1:8000'
    Write-Host 'Wi-Fi: start_wifi.bat on PC, then use the displayed PC URL on phone.'
} catch {
    Write-Host ('ERROR: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
