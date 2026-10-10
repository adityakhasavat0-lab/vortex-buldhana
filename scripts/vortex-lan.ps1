function Get-VortexLanNetwork {
  $routes = @(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
    Sort-Object RouteMetric, InterfaceMetric)

  foreach ($route in $routes) {
    $addresses = @(Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $route.InterfaceIndex -ErrorAction SilentlyContinue |
      Where-Object { $_.AddressState -eq "Preferred" -and $_.PrefixLength -gt 0 })
    foreach ($address in $addresses) {
      $ip = [System.Net.IPAddress]::Parse($address.IPAddress)
      $octets = $address.IPAddress.Split(".") | ForEach-Object { [int]$_ }
      if ($octets.Count -ne 4 -or $octets[0] -eq 127 -or $octets[0] -eq 169) {
        continue
      }
      $isPrivate = $octets[0] -eq 10 -or
        ($octets[0] -eq 172 -and $octets[1] -ge 16 -and $octets[1] -le 31) -or
        ($octets[0] -eq 192 -and $octets[1] -eq 168)
      if (-not $isPrivate -or $ip.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
        continue
      }

      $prefixLength = [int]$address.PrefixLength
      $networkOctets = for ($index = 0; $index -lt 4; $index += 1) {
        $bits = [Math]::Max(0, [Math]::Min(8, $prefixLength - ($index * 8)))
        $mask = if ($bits -eq 0) { 0 } else { (255 -shl (8 - $bits)) -band 255 }
        $octets[$index] -band $mask
      }
      return [pscustomobject]@{
        Address = $address.IPAddress
        Cidr = "$($networkOctets -join '.')/$prefixLength"
      }
    }
  }
  throw "No private IPv4 address was found on the active network. Connect this laptop and phone to the same Wi-Fi."
}
