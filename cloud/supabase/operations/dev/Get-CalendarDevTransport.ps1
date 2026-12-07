#requires -Version 7.4
# Non-secret settings for the confirmed DEV Session pooler only.
$project='wwlbxrdnrojqkhdxkzdx'
# Verified in Connect > Session pooler for the project above, not inferred from region.
$endpoint='aws-0-ca-central-1.pooler.supabase.com'
if ($env:SHARED_CALENDAR_DB_HOST -and $env:SHARED_CALENDAR_DB_HOST -ine $endpoint) { throw 'CC_DEV_GATE:pooler_config_conflict' }
if (($env:NEXT_PUBLIC_SUPABASE_URL -and $env:NEXT_PUBLIC_SUPABASE_URL -cne "https://$project.supabase.co") -or
      ($env:SHARED_CALENDAR_DB_PORT -and $env:SHARED_CALENDAR_DB_PORT -ne '5432') -or
      $env:SHARED_CALENDAR_DEV_MANUAL -eq '1' -or $env:NEXT_PUBLIC_CALENDAR_V2_RETIRED -eq '1') { throw 'Configuracion DEV incompatible' }
  # Public hosted Supabase CA, not a certificate obtained from the target socket.
  $url='https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt'
  $cached=Join-Path $env:LOCALAPPDATA 'Coffeecito/Certificates/DEV/supabase-dev-root.crt'
  if (Test-Path -LiteralPath $cached -PathType Leaf) { $pem=[IO.File]::ReadAllText($cached) }
  else {
    $response=Invoke-WebRequest -Uri $url -MaximumRedirection 0 -TimeoutSec 15
    $pem=[Text.Encoding]::ASCII.GetString($response.RawContentStream.ToArray())
  }
if ($pem -cnotmatch '\A\s*-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*\z') { throw 'Se requiere un unico certificado publico' }
$cert=[Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPem($pem)
try {
  if ($cert.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256) -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA') { throw 'CC_DEV_GATE:ca_pin' }
  if (!$cert.Extensions['2.5.29.19'].CertificateAuthority -or (Get-Date) -lt $cert.NotBefore -or (Get-Date) -gt $cert.NotAfter) { throw 'CA no valida' }
} finally { $cert.Dispose() }
[pscustomobject]@{Project=$project; Endpoint=$endpoint; Ca=$pem}
