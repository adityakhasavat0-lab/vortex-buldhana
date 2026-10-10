$ErrorActionPreference = "Stop"
. "$PSScriptRoot\vortex-lan.ps1"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$network = Get-VortexLanNetwork
$env:AADI_BIND = "0.0.0.0"
$env:PORT = "8000"
$env:AADI_LAN_SHARE = "1"
$env:AADI_LAN_CIDR = $network.Cidr
$env:VORTEX_LAN_IP = $network.Address
if ([string]::IsNullOrWhiteSpace($env:AADI_ACCESS_TOKEN)) {
  $tokenBytes = New-Object byte[] 32
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($tokenBytes)
  }
  finally {
    $generator.Dispose()
  }
  $env:AADI_ACCESS_TOKEN = [Convert]::ToBase64String($tokenBytes).TrimEnd("=").Replace("+", "").Replace("/", "")
}

Write-Host "Vortex LAN server: http://$($network.Address):8000"
Write-Host "Allowed private subnet: $($network.Cidr)"
Write-Host "Keep Windows Firewall restricted to the Private network profile."
Write-Host "Open the Android update QR on this laptop at http://127.0.0.1:8000/app-update.html"
Push-Location $root
try {
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) {
    throw "The Vortex web build failed."
  }
  & (Join-Path $root ".venv-2\Scripts\python.exe") (Join-Path $root "agent.py")
  if ($LASTEXITCODE -ne 0) {
    throw "Vortex server exited with code $LASTEXITCODE."
  }
}
finally {
  Pop-Location
}
