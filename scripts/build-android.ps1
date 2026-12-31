param(
  [switch]$SkipWebBuild
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\vortex-lan.ps1"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$network = Get-VortexLanNetwork
$portableJdk = Join-Path $env:LOCALAPPDATA "VortexTools\jdk-21"
$bundledJdk = Join-Path $env:ProgramFiles "Android\Android Studio\jbr"
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -and (Test-Path (Join-Path $portableJdk "bin\java.exe"))) {
  $env:JAVA_HOME = $portableJdk
}
elseif ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -and (Test-Path (Join-Path $bundledJdk "bin\java.exe"))) {
  $env:JAVA_HOME = $bundledJdk
}
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -or -not (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  throw "Java was not found. Install Android Studio or set JAVA_HOME to a supported JDK."
}
$configPath = Join-Path $root "capacitor.config.json"
$originalCapacitorConfig = [System.IO.File]::ReadAllText($configPath)
$appGradlePath = Join-Path $root "android\app\build.gradle"
$originalAppGradle = [System.IO.File]::ReadAllText($appGradlePath)
$versionCodeChanged = $false
$debugBuildSucceeded = $false

Push-Location $root
try {
  $config = $originalCapacitorConfig | ConvertFrom-Json
  if (-not ($config.PSObject.Properties.Name -contains "server")) {
    $config | Add-Member -NotePropertyName "server" -NotePropertyValue ([pscustomobject]@{})
  }
  $config.server | Add-Member -NotePropertyName "url" -NotePropertyValue "http://$($network.Address):8000" -Force
  $config.server | Add-Member -NotePropertyName "cleartext" -NotePropertyValue $true -Force
  $json = $config | ConvertTo-Json -Depth 20
  [System.IO.File]::WriteAllText($configPath, $json, (New-Object System.Text.UTF8Encoding($false)))
  $appGradle = $originalAppGradle
  if ($appGradle -notmatch '(?m)^(\s*versionCode\s+)(\d+)') {
    throw "Could not find the Android versionCode in android/app/build.gradle."
  }
  $nextVersionCode = [int]$Matches[2] + 1
  $versionReplacement = '${1}' + $nextVersionCode
  $appGradle = [regex]::Replace(
    $appGradle,
    '(?m)^(\s*versionCode\s+)\d+',
    $versionReplacement
  )
  [System.IO.File]::WriteAllText($appGradlePath, $appGradle, (New-Object System.Text.UTF8Encoding($false)))
  $versionCodeChanged = $true
  if (-not $SkipWebBuild) {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "The Vortex web build failed." }
  }
  & npx.cmd cap sync android
  if ($LASTEXITCODE -ne 0) { throw "Capacitor could not sync the Android app." }
  Push-Location (Join-Path $root "android")
  try {
    & .\gradlew.bat assembleDebug
    if ($LASTEXITCODE -ne 0) { throw "The Android debug APK build failed." }
    $debugBuildSucceeded = $true
  }
  finally {
    Pop-Location
  }
  & node.exe (Join-Path $root "scripts\generate-app-qr.mjs") "http://$($network.Address):8000/download/vortex.apk"
  if ($LASTEXITCODE -ne 0) { throw "Could not generate the Android update QR code." }
  Write-Host "APK: $(Join-Path $root 'android\app\build\outputs\apk\debug\app-debug.apk')"
  Write-Host "QR page: http://127.0.0.1:8000/app-update.html"
  Write-Host "Android server URL: http://$($network.Address):8000"
}
finally {
  try {
    [System.IO.File]::WriteAllText(
      $configPath,
      $originalCapacitorConfig,
      (New-Object System.Text.UTF8Encoding($false))
    )
    if ($versionCodeChanged -and -not $debugBuildSucceeded) {
      [System.IO.File]::WriteAllText(
        $appGradlePath,
        $originalAppGradle,
        (New-Object System.Text.UTF8Encoding($false))
      )
    }
  }
  finally {
    Pop-Location
  }
}
