param(
  [string]$ServerUrl = ""
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$runtimeConfigPath = Join-Path $root "static\vortex-config.json"
$capacitorConfigPath = Join-Path $root "capacitor.config.json"
$appGradlePath = Join-Path $root "android\app\build.gradle"
$firebaseConfigPath = Join-Path $root "static\firebase-config.json"
$googleServicesPath = Join-Path $root "android\app\google-services.json"

$portableJdk = Join-Path $env:LOCALAPPDATA "VortexTools\jdk-21"
$bundledJdk = Join-Path $env:ProgramFiles "Android\Android Studio\jbr"
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -and (Test-Path (Join-Path $portableJdk "bin\java.exe"))) {
  $env:JAVA_HOME = $portableJdk
}
elseif ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -and (Test-Path (Join-Path $bundledJdk "bin\java.exe"))) {
  $env:JAVA_HOME = $bundledJdk
}
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -or -not (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  throw "Java 21 was not found. Install Android Studio or set JAVA_HOME to a supported JDK."
}

$signingVariables = @(
  "VORTEX_PLAY_UPLOAD_KEYSTORE",
  "VORTEX_PLAY_UPLOAD_STORE_PASSWORD",
  "VORTEX_PLAY_UPLOAD_KEY_ALIAS",
  "VORTEX_PLAY_UPLOAD_KEY_PASSWORD"
)
foreach ($variable in $signingVariables) {
  if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($variable))) {
    throw "Set all VORTEX_PLAY_UPLOAD_* signing variables in the process environment before building."
  }
}
if (-not (Test-Path -LiteralPath $env:VORTEX_PLAY_UPLOAD_KEYSTORE -PathType Leaf)) {
  throw "VORTEX_PLAY_UPLOAD_KEYSTORE must point to an existing private upload keystore."
}
if (-not (Test-Path -LiteralPath $firebaseConfigPath -PathType Leaf)) {
  throw "Add the private Firebase Web config at static\firebase-config.json before building."
}
if (-not (Test-Path -LiteralPath $googleServicesPath -PathType Leaf)) {
  throw "Add google-services.json for the matching com.vortex.app Firebase Android app before building."
}

$webFirebaseConfig = Get-Content -LiteralPath $firebaseConfigPath -Raw | ConvertFrom-Json
$androidFirebaseConfig = Get-Content -LiteralPath $googleServicesPath -Raw | ConvertFrom-Json
if ($webFirebaseConfig.projectId -ne $androidFirebaseConfig.project_info.project_id) {
  throw "The Firebase Web and Android configuration files must belong to the same project."
}
$androidClients = @(
  $androidFirebaseConfig.client | Where-Object {
    $_.client_info.android_client_info.package_name -eq "com.vortex.app"
  }
)
if ($androidClients.Count -ne 1) {
  throw "google-services.json must contain exactly one Android client for com.vortex.app."
}

$originalRuntimeConfig = [System.IO.File]::ReadAllText($runtimeConfigPath)
$originalCapacitorConfig = [System.IO.File]::ReadAllText($capacitorConfigPath)
$originalAppGradle = [System.IO.File]::ReadAllText($appGradlePath)
$playVersionCodeChanged = $false
$playReleaseSucceeded = $false
$nextVersionCode = 0

Push-Location $root
try {
  $runtimeConfig = $originalRuntimeConfig | ConvertFrom-Json
  if (-not [string]::IsNullOrWhiteSpace($ServerUrl)) {
    $runtimeConfig.apiBaseUrl = $ServerUrl.TrimEnd("/")
  }
  $apiUri = $null
  $isValidApiUrl = [Uri]::TryCreate(
    [string]$runtimeConfig.apiBaseUrl,
    [UriKind]::Absolute,
    [ref]$apiUri
  )
  if (-not $isValidApiUrl -or $apiUri.Scheme -ne "https" -or $apiUri.IsLoopback) {
    throw "The Vortex API URL must be a public HTTPS URL."
  }
  $apiBaseUrl = $apiUri.GetLeftPart([System.UriPartial]::Path).TrimEnd("/")

  $capacitorConfig = $originalCapacitorConfig | ConvertFrom-Json
  [void]$capacitorConfig.PSObject.Properties.Remove("server")
  $bundledCapacitorConfig = $capacitorConfig | ConvertTo-Json -Depth 20
  $appGradle = $originalAppGradle
  $versionCodeMatch = [regex]::Match($appGradle, '(?m)^(\s*versionCode\s+)(\d+)')
  if (-not $versionCodeMatch.Success) {
    throw "Could not find the Android versionCode in android/app/build.gradle."
  }
  $nextVersionCode = [int]$versionCodeMatch.Groups[2].Value + 1
  $versionReplacement = '${1}' + $nextVersionCode
  $appGradle = [regex]::Replace($appGradle, '(?m)^(\s*versionCode\s+)\d+', $versionReplacement, 1)
  [System.IO.File]::WriteAllText($appGradlePath, $appGradle, (New-Object System.Text.UTF8Encoding($false)))
  $playVersionCodeChanged = $true
  [System.IO.File]::WriteAllText(
    $capacitorConfigPath,
    $bundledCapacitorConfig,
    (New-Object System.Text.UTF8Encoding($false))
  )
  [System.IO.File]::WriteAllText(
    $runtimeConfigPath,
    (@{ apiBaseUrl = $apiBaseUrl } | ConvertTo-Json -Depth 5),
    (New-Object System.Text.UTF8Encoding($false))
  )

  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw "The Vortex web build failed." }
  $builtRuntimeConfigPath = Join-Path $root "www\vortex-config.json"
  if (-not (Test-Path -LiteralPath $builtRuntimeConfigPath)) {
    throw "The production API config was not included in the Android web assets."
  }
  $builtApiBaseUrl = (Get-Content -LiteralPath $builtRuntimeConfigPath -Raw | ConvertFrom-Json).apiBaseUrl
  if ($builtApiBaseUrl -ne $apiBaseUrl) {
    throw "The bundled app does not point to the selected HTTPS API."
  }
  & npx.cmd cap sync android
  if ($LASTEXITCODE -ne 0) { throw "Capacitor could not sync the Android app." }

  $androidRuntimeConfigPath = Join-Path $root "android\app\src\main\assets\public\vortex-config.json"
  $packagedCapacitorConfigPath = Join-Path $root "android\app\src\main\assets\capacitor.config.json"
  $hasAndroidRuntimeConfig = Test-Path -LiteralPath $androidRuntimeConfigPath
  $hasPackagedCapacitorConfig = Test-Path -LiteralPath $packagedCapacitorConfigPath
  if (-not $hasAndroidRuntimeConfig -or -not $hasPackagedCapacitorConfig) {
    throw "Capacitor did not package the production runtime configuration."
  }
  $packagedConfig = Get-Content -LiteralPath $packagedCapacitorConfigPath -Raw | ConvertFrom-Json
  $packagedApiBaseUrl = (Get-Content -LiteralPath $androidRuntimeConfigPath -Raw | ConvertFrom-Json).apiBaseUrl
  if ($packagedConfig.server.url -or $packagedApiBaseUrl -ne $apiBaseUrl) {
    throw "The packaged Android app contains an unsafe server override or the wrong API URL."
  }

  Push-Location (Join-Path $root "android")
  try {
    & .\gradlew.bat bundleRelease
    if ($LASTEXITCODE -ne 0) { throw "The signed Play Store AAB build failed." }
  }
  finally {
    Pop-Location
  }
  $aabPath = Join-Path $root "android\app\build\outputs\bundle\release\app-release.aab"
  if (-not (Test-Path -LiteralPath $aabPath -PathType Leaf)) {
    throw "The Play Store AAB was not created."
  }
  $jarsignerPath = Join-Path $env:JAVA_HOME "bin\jarsigner.exe"
  if (-not (Test-Path -LiteralPath $jarsignerPath)) {
    throw "jarsigner.exe was not found in JAVA_HOME; the release bundle could not be verified."
  }
  & $jarsignerPath -verify $aabPath
  if ($LASTEXITCODE -ne 0) { throw "The Play Store AAB signature verification failed." }
  $playReleaseSucceeded = $true
}
finally {
  try {
    [System.IO.File]::WriteAllText(
      $runtimeConfigPath,
      $originalRuntimeConfig,
      (New-Object System.Text.UTF8Encoding($false))
    )
    [System.IO.File]::WriteAllText(
      $capacitorConfigPath,
      $originalCapacitorConfig,
      (New-Object System.Text.UTF8Encoding($false))
    )
    if (-not $playReleaseSucceeded -and $playVersionCodeChanged) {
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

Write-Host "Play Store AAB: $(Join-Path $root 'android\app\build\outputs\bundle\release\app-release.aab')"
Write-Host "Reserved Android versionCode: $nextVersionCode"
Write-Host "This script builds but does not upload or publish to Google Play."
