#requires -Version 7.4
[CmdletBinding()]
param(
  [ValidateSet('SelfTest','OneDriveTrial','VerifyTrialDownload','VerifyBackupDownload','Provision','Restore','Backup','CheckLocal','StartDev','EnableRuntimeLoginAndVerify','CutoverDev')]
  [string]$Action='SelfTest',
  [string]$RecoveryFile,
  [ValidateRange(1,65535)][int]$Port=3000
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$VerbosePreference='SilentlyContinue'
$DebugPreference='SilentlyContinue'
if (!$IsWindows) { throw 'STOP: Windows DPAPI required for this launcher.' }
$project='wwlbxrdnrojqkhdxkzdx'
$domain=if ($Action -in 'SelfTest','OneDriveTrial','VerifyTrialDownload') {'fixture'} else {'dev'}
$context=[Text.Encoding]::UTF8.GetBytes("Coffeecito/calendar/$project/$domain/v1")
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
$web=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))

function Clear-Bytes([byte[]]$b) { if ($null -ne $b) { [Array]::Clear($b) } }
function Hash([byte[]]$b) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)).ToLowerInvariant() }
function Random32 { return ,([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) }
function Same([byte[]]$a,[byte[]]$b) { [Security.Cryptography.CryptographicOperations]::FixedTimeEquals($a,$b) }

$oneDriveRoot=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'OneDrive'
$approvedFolder=Join-Path $oneDriveRoot 'Coffeecito respaldo'
function Approved-Folder([string]$dir) {
  return ($dir -ieq $approvedFolder -and $env:OneDrive -ieq $oneDriveRoot)
}
function Cloud-Placeholder([string]$path) {
  # Only the tag header, never interpret or print provider-specific reparse data.
  $output=@(& "$env:SystemRoot\System32\fsutil.exe" reparsepoint query $path 2>$null)
  return ($LASTEXITCODE -eq 0 -and $output.Count -gt 0 -and $output[0] -match '\b0x9000[0-9a-f]01a\b')
}
function Check-Location([string]$path) {
  $approved=Approved-Folder $path
  for ($d=[IO.DirectoryInfo]::new($path); $null -ne $d; $d=$d.Parent) {
    if ($d.Exists -and ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      if (!$approved -or $d.FullName -notin $oneDriveRoot,$approvedFolder -or !(Cloud-Placeholder $d.FullName)) { throw 'Indirect path' }
    }
    if (Test-Path -LiteralPath (Join-Path $d.FullName '.git')) { throw 'Git directory' }
  }
}
function Private-Directory([string]$path) {
  Check-Location $path
  $d=[IO.DirectoryInfo]::new($path)
  if (!$d.Exists) {
    $acl=[Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    [IO.FileSystemAclExtensions]::Create($d,$acl)
  }
  $acl=Get-Acl -LiteralPath $path
  $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
  if (!$acl.AreAccessRulesProtected -or !$rules.Count -or @($rules | Where-Object {$_.IdentityReference -ne $sid}).Count) { throw 'Unexpected directory ACL' }
}
function Write-New([string]$path,[byte[]]$b) {
  $dir=[IO.Path]::GetDirectoryName($path)
  if (![IO.Directory]::Exists($dir) -or [IO.File]::Exists($path)) { throw 'Destination unavailable' }
  $tmp=Join-Path $dir ([guid]::NewGuid().ToString()+'.tmp')
  try {
    $s=[IO.File]::Open($tmp,'CreateNew','Write','None')
    try { $s.Write($b); $s.Flush($true) } finally { $s.Dispose() }
    [IO.File]::Move($tmp,$path,$false)
  } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
}
function Read-Packet([string]$path) {
  $f=[IO.FileInfo]::new($path)
  if (!$f.Exists -or $f.Length -gt 65536 -or $f.Length -lt 29) { throw 'Invalid encrypted file' }
  if (($f.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
      (!(Approved-Folder $f.DirectoryName) -or !(Cloud-Placeholder $path))) { throw 'Indirect file' }
  return ,([IO.File]::ReadAllBytes($path))
}
function Wrap([byte[]]$plain,[byte[]]$key) {
  $iv=[Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
  $tag=[byte[]]::new(16); $cipher=[byte[]]::new($plain.Length)
  $aes=[Security.Cryptography.AesGcm]::new($key,16)
  try { $aes.Encrypt($iv,$plain,$cipher,$tag,$context); return ,([byte[]]($iv+$tag+$cipher)) }
  finally { $aes.Dispose() }
}
function Unwrap([byte[]]$packet,[byte[]]$key) {
  if ($packet.Length -le 28 -or $packet.Length -gt 65536) { throw 'Invalid recovery packet' }
  $plain=[byte[]]::new($packet.Length-28)
  $aes=[Security.Cryptography.AesGcm]::new($key,16)
  try { $aes.Decrypt([byte[]]$packet[0..11],[byte[]]$packet[28..($packet.Length-1)],[byte[]]$packet[12..27],$plain,$context); return ,$plain }
  catch { Clear-Bytes $plain; throw } finally { $aes.Dispose() }
}
function Make-Payload([byte[]]$recovery) {
  $a=Random32; $h=Random32; $p=Random32
  try {
    $data=@{version=1;project=$project;domain=$domain;password=[Convert]::ToBase64String($p)
      ring=@{active=1;keys=@{'1'=[Convert]::ToBase64String($a)}}
      hmac=[Convert]::ToBase64String($h);pin=(Hash $h);recoveryPin=(Hash $recovery)}
    return ,([Text.Encoding]::UTF8.GetBytes(($data | ConvertTo-Json -Depth 5 -Compress)))
  } finally { Clear-Bytes $a; Clear-Bytes $h; Clear-Bytes $p }
}
function Parse([byte[]]$plain) {
  $v=ConvertFrom-Json -AsHashtable -InputObject ([Text.Encoding]::UTF8.GetString($plain))
  if ($v.version -ne 1 -or $v.project -cne $project -or $v.domain -cne $domain -or !$v.ring.keys.Contains([string]$v.ring.active) -or $v.recoveryPin -cnotmatch '^[0-9a-f]{64}$') { throw 'Payload format' }
  $h=[Convert]::FromBase64String($v.hmac)
  try { if ($v.pin -cne (Hash $h)) { throw 'Pin mismatch' } } finally { Clear-Bytes $h }
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach ($s in (@($v.password,$v.hmac)+@($v.ring.keys.Values))) {
    $b=[Convert]::FromBase64String($s)
    try { if ($b.Length -ne 32 -or [Convert]::ToBase64String($b) -cne $s -or !$seen.Add($s)) { throw 'Invalid key' } }
    finally { Clear-Bytes $b }
  }
  return $v
}
function Save-Local([string]$path,[byte[]]$plain) {
  $null=Parse $plain
  $enc=[Security.Cryptography.ProtectedData]::Protect($plain,$context,'CurrentUser')
  Write-New $path $enc
}
function Load-Local([string]$path) {
  return ,([Security.Cryptography.ProtectedData]::Unprotect((Read-Packet $path),$context,'CurrentUser'))
}
function Save-Portably([string]$path,[byte[]]$plain,[byte[]]$key) {
  $v=Parse $plain
  if ((Hash $key) -cne $v.recoveryPin) { throw 'Wrong recovery key' }
  Write-New $path (Wrap $plain $key)
  $roundtrip=Unwrap (Read-Packet $path) $key
  try { if (!(Same $plain $roundtrip)) { throw 'Recovery verification failed' } } finally { Clear-Bytes $roundtrip }
}
function Recover([string]$copy,[byte[]]$key,[string]$newLocal) {
  # No DPAPI input here. Only the destination is bound to the current Windows profile.
  $p=Unwrap (Read-Packet $copy) $key
  try {
    $v=Parse $p
    if ((Hash $key) -cne $v.recoveryPin) { throw 'Wrong recovery key' }
    Save-Local $newLocal $p
    $check=Load-Local $newLocal
    try { if (!(Same $p $check)) { throw 'Restore verification failed' } } finally { Clear-Bytes $check }
  } finally { Clear-Bytes $p }
}
function Owner-Key {
  $s=Read-Host 'Clave de recuperacion (no se muestra)' -AsSecureString
  try {
    $key=[Convert]::FromBase64String([Net.NetworkCredential]::new('',$s).Password.Trim())
    if ($key.Length -ne 32) { throw 'Invalid recovery key' }
    return ,$key
  } finally { $s.Dispose() }
}
function New-OwnerKey {
  $k=Random32
  try {
    # Never send the recovery key to stdout, clipboard, command arguments or a transcript.
    Add-Type -AssemblyName PresentationFramework
    $answer=[Windows.MessageBox]::Show("Anota esta unica clave en papel y guardala separada de la copia. No hagas capturas ni la pegues en el chat.`n`n"+[Convert]::ToBase64String($k),'Recuperacion Coffeecito DEV','OKCancel')
    if ($answer -ne 'OK') { throw 'Cancelled' }
    $typed=Owner-Key
    try { if (!(Same $k $typed)) { throw 'Recovery confirmation mismatch' } } finally { Clear-Bytes $typed }
    return ,$k
  } catch { Clear-Bytes $k; throw }
}
function Run-Child([byte[]]$plain,[bool]$start) {
  $v=Parse $plain
  $pi=[Diagnostics.ProcessStartInfo]::new()
  $pi.UseShellExecute=$false; $pi.FileName=(Get-Command node -CommandType Application | Select-Object -First 1).Source
  $pi.WorkingDirectory=$web
  $envs=$pi.Environment
  $envs['NEXT_PUBLIC_CALENDAR_V2_RETIRED']='0'; $envs['SHARED_CALENDAR_DEV_MANUAL']='0'
  $envs['SHARED_CALENDAR_DB_PASSWORD']=$v.password
  $envs['SHARED_CALENDAR_KEYRING']=($v.ring | ConvertTo-Json -Depth 4 -Compress)
  $envs['SHARED_CALENDAR_HMAC_KEY']=$v.hmac; $envs['SHARED_CALENDAR_HMAC_SHA256']=$v.pin
  if ($start) {
    if ($domain -ne 'dev') { throw 'Fixture cannot start DEV' }
    # Read the candidate's effective Next configuration; never replace a mismatched project.
    $argv=@('-e','const port=process.argv[1];const expected=process.argv[2];require("@next/env").loadEnvConfig(process.cwd(),true,{info(){},error(){throw Error("Invalid DEV configuration")}});if(process.env.NEXT_PUBLIC_SUPABASE_URL!==expected){console.error("STOP: DEV project required");process.exit(1)}const cli=require.resolve("next/dist/bin/next");process.argv=[process.execPath,cli,"dev","--hostname","127.0.0.1","--port",port];require(cli)',"$Port","https://$project.supabase.co")
  } else {
    $argv=@('--disable-warning=ExperimentalWarning','--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','--experimental-strip-types','--input-type=module','-e',
      'import {calendarKeys} from "./lib/server/sharedCalendarStore.ts";const e=process.env;try{calendarKeys(e.SHARED_CALENDAR_KEYRING,e.SHARED_CALENDAR_HMAC_KEY,e.SHARED_CALENDAR_HMAC_SHA256);if(!e.SHARED_CALENDAR_DB_PASSWORD||e.SHARED_CALENDAR_DEV_MANUAL!=="0"||e.NEXT_PUBLIC_CALENDAR_V2_RETIRED!=="0")throw Error();}catch{process.exitCode=1;}')
  }
  foreach ($arg in $argv) { $pi.ArgumentList.Add($arg) }
  $p=[Diagnostics.Process]::Start($pi)
  try { $p.WaitForExit(); if ($p.ExitCode -ne 0) { throw 'Child failed' } } finally { $p.Dispose() }
}
function Must-Fail([scriptblock]$op) {
  try { $null=& $op } catch { return }
  throw 'Negative test unexpectedly succeeded'
}
function Test-Fixture {
  $dir=Join-Path ([IO.Path]::GetTempPath()) ('cc-vault-fixture-'+[guid]::NewGuid())
  Private-Directory $dir
  $loc=Join-Path $dir 'original.dpapi'; $rec=Join-Path $dir 'recovery.ccvault'; $rest=Join-Path $dir 'restored.dpapi'
  $k=Random32; $bad=Random32; $plain=Make-Payload $k
  try {
    Save-Portably $rec $plain $k
    Save-Local $loc $plain
    Must-Fail { Save-Local $loc $plain }
    Must-Fail { Save-Portably $rec $plain $k }
    $disk=Load-Local $loc
    try { if (!(Same $plain $disk)) { throw 'DPAPI roundtrip' } } finally { Clear-Bytes $disk }
    [IO.File]::Delete($loc)
    Must-Fail { Recover $rec $bad $rest }
    $packet=Read-Packet $rec; $packet[28]=$packet[28] -bxor 1
    Must-Fail { Unwrap $packet $k }
    if ([IO.File]::Exists($rest)) { throw 'Failed restore wrote state' }
    Recover $rec $k $rest
    $restored=Load-Local $rest
    try {
      if (!(Same $restored $plain)) { throw 'Recovered values differ' }
      Run-Child $restored $false
    } finally { Clear-Bytes $restored }
    Write-Output 'PASS: synthetic DPAPI, independent portable recovery, tamper/wrong key refusal, no overwrite, child runtime configuration (offline).'
  } finally {
    Clear-Bytes $plain; Clear-Bytes $k; Clear-Bytes $bad
    foreach ($f in @($loc,$rest,$rec)) { if ([IO.File]::Exists($f)) { [IO.File]::Delete($f) } }
    [IO.Directory]::Delete($dir,$false)
  }
}
function Test-OneDrive {
  if ($domain -ne 'fixture') { throw 'Fixture only' }
  $temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath())
  if ($temp.StartsWith($oneDriveRoot,[StringComparison]::OrdinalIgnoreCase)) { throw 'Local temp required' }
  if ($Action -eq 'OneDriveTrial') {
    $id=[Guid]::NewGuid().ToString('N')
    $name="CAL-PRUEBA-$id.ccvault"
    $packet=Recovery-Destination (Join-Path $approvedFolder $name)
    Must-Fail { Recovery-Destination (Join-Path $oneDriveRoot $name) }
    Must-Fail { Recovery-Destination (Join-Path $approvedFolder "sub\$name") }
    Must-Fail { Recovery-Destination (Join-Path $approvedFolder "prueba.txt:flujo.ccvault") }
  } else {
    $downloads=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'
    if (!$RecoveryFile -or ![IO.Path]::IsPathFullyQualified($RecoveryFile)) { throw 'Downloaded fixture required' }
    $packet=[IO.Path]::GetFullPath($RecoveryFile)
    if ([IO.Path]::GetDirectoryName($packet) -ine $downloads -or
        [IO.Path]::GetFileName($packet) -cnotmatch '^CAL-PRUEBA-([a-f0-9]{32})\.ccvault$') { throw 'Original filename in Downloads required' }
    $id=$Matches[1]
    Check-Location $downloads
  }
  $dir=Join-Path $temp "cc-calendar-roundtrip-$id"
  if ($Action -eq 'VerifyTrialDownload' -and ![IO.Directory]::Exists($dir)) { throw 'Missing fixture receipt' }
  Private-Directory $dir
  $receipt=Join-Path $dir 'fixture-only.receipt'
  $restored=Join-Path $dir 'restored.dpapi'
  if ($Action -eq 'OneDriveTrial') {
    $key=Random32; $plain=Make-Payload $key
    try {
      Save-Portably $packet $plain $key
      # Stand-in for the owner's offline paper key; synthetic only, outside the sync folder.
      $expected=[Security.Cryptography.SHA256]::HashData($plain)
      $digest=[Security.Cryptography.SHA256]::HashData((Read-Packet $packet))
      Write-New $receipt ([byte[]]($key+$expected+$digest))
    } finally { Clear-Bytes $key; Clear-Bytes $plain }
  }
  $record=Read-Packet $receipt
  try {
    if ($record.Length -ne 96) { throw 'Invalid fixture receipt' }
    if (!(Same ([byte[]]$record[64..95]) ([Security.Cryptography.SHA256]::HashData((Read-Packet $packet))))) { throw 'Unexpected file' }
    $key=[byte[]]$record[0..31]
    try { Recover $packet $key $restored } finally { Clear-Bytes $key }
    $decoded=Load-Local $restored
    try { if (!(Same ([byte[]]$record[32..63]) ([Security.Cryptography.SHA256]::HashData($decoded)))) { throw 'Different payload' } }
    finally { Clear-Bytes $decoded }
    [IO.File]::Delete($restored)
  } finally { Clear-Bytes $record }
  if ($Action -eq 'OneDriveTrial') {
    Write-Output "PASS: local fixture recovery and destination restrictions. Web download pending: $name"
  } else {
    [IO.File]::Delete($receipt)
    [IO.Directory]::Delete($dir,$false)
    Write-Output 'PASS: downloaded fixture matches original ciphertext and recovers the complete original payload.'
  }
}
function Verify-BackupDownload {
  $name='calendar-dev-v1.ccvault'
  $downloads=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'
  Check-Location $downloads
  $packet=Read-Packet (Join-Path $downloads $name)
  $source=Recovery-Destination (Join-Path $approvedFolder $name)
  if (!(Same $packet (Read-Packet $source))) { throw 'Different download' }
  $root=Join-Path $env:LOCALAPPDATA 'Coffeecito/calendar-shared-dev-v1'
  if (![IO.Directory]::Exists($root)) { throw 'No reference vault' }
  Check-Location $root
  $key=Owner-Key
  try {
    # Recovery uses only the downloaded packet and owner key. DPAPI is a comparison oracle, not an input.
    $recovered=Unwrap $packet $key
    try {
      $v=Parse $recovered
      if ($v.recoveryPin -cne (Hash $key)) { throw 'Recovery key mismatch' }
      $reference=Load-Local (Join-Path $root 'runtime.dpapi')
      try { if (!(Same $recovered $reference)) { throw 'Recovery mismatch' } } finally { Clear-Bytes $reference }
    } finally { Clear-Bytes $recovered }
  } finally { Clear-Bytes $key }
  Write-Output 'PASS: real download authenticated and recovered in memory; complete payload matches active vault. No database connection.'
}
function Recovery-Destination([string]$RecoveryFile) {
  if (!$RecoveryFile -or ![IO.Path]::IsPathFullyQualified($RecoveryFile)) { throw 'Absolute external path required' }
  $copy=[IO.Path]::GetFullPath($RecoveryFile)
  if ($copy -match '^\\\\([^\\]+)\\') {
    $hostName=$Matches[1]
    if ($hostName -in '.','?','localhost',$env:COMPUTERNAME -or $hostName -match '^127\.' -or $hostName -like "$env:COMPUTERNAME.*") { throw 'External share required' }
  }
  $parent=[IO.Path]::GetDirectoryName($copy)
  if ([IO.Path]::GetFileName($copy).IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) { throw 'Invalid filename' }
  Check-Location $parent
  if (![IO.Directory]::Exists($parent) -or [IO.Path]::GetExtension($copy) -ine '.ccvault' -or
      (!(Approved-Folder $parent) -and !$copy.StartsWith('\\') -and [IO.DriveInfo]::new([IO.Path]::GetPathRoot($copy)).DriveType -notin 'Removable','Network')) {
    throw 'Expected existing external destination'
  }
  return $copy
}
try {
  if ($Action -eq 'SelfTest') { Test-Fixture; return }
  if ($Action -eq 'VerifyBackupDownload') { Verify-BackupDownload; return }
  if ($Action -in 'OneDriveTrial','VerifyTrialDownload') { Test-OneDrive; return }
  $root=Join-Path $env:LOCALAPPDATA 'Coffeecito/calendar-shared-dev-v1'
  Private-Directory $root
  $local=Join-Path $root 'runtime.dpapi'
  if ($Action -eq 'CutoverDev') {
    $ops=Join-Path $web '../supabase/operations/dev'
    $transport=& (Join-Path $ops 'Get-CalendarDevTransport.ps1')
    $plain=Load-Local $local
    try {
      $v=Parse $plain
      $admin=Read-Host 'Contrasena administrativa postgres DEV para el corte autorizado' -AsSecureString
      try {
        $pi=[Diagnostics.ProcessStartInfo]::new((Get-Command node -CommandType Application | Select-Object -First 1).Source)
        $pi.WorkingDirectory=$web; $pi.UseShellExecute=$false; $pi.RedirectStandardInput=$true
        $pi.StandardInputEncoding=[Text.UTF8Encoding]::new($false)
        foreach ($arg in @('--disable-warning=ExperimentalWarning','--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','--experimental-strip-types',
          (Join-Path $ops 'cutover-calendar.mjs'),'--execute')) { $pi.ArgumentList.Add($arg) }
        $payload=@{admin=[Net.NetworkCredential]::new('',$admin).Password;ca=$transport.Ca;endpoint=$transport.Endpoint;
          vault=@{password=$v.password;hmac=$v.hmac;pin=$v.pin;ring=$v.ring}}
        $p=[Diagnostics.Process]::Start($pi)
        try {
          $p.StandardInput.Write(($payload | ConvertTo-Json -Compress -Depth 6)); $p.StandardInput.Close()
          $p.WaitForExit(); if($p.ExitCode -ne 0){throw 'Cutover stopped'}
        } finally { $p.Dispose(); $payload=$null }
      } finally { $admin.Dispose() }
    } finally { Clear-Bytes $plain }
    return
  }
  if ($Action -in 'EnableRuntimeLogin','EnableRuntimeLoginAndVerify') {
    $plain=Load-Local $local
    try {
      $credential=ConvertTo-SecureString -AsPlainText -Force -String ((Parse $plain).password)
      try { & (Join-Path $web '../supabase/operations/dev/Enable-CalendarRuntimeLogin.ps1') -RuntimePassword $credential -VerifyRuntime:($Action -eq 'EnableRuntimeLoginAndVerify') }
      finally { $credential.Dispose() }
    } finally { Clear-Bytes $plain }
    return
  }
  if ($Action -in 'StartDev','CheckLocal') {
    $plain=Load-Local $local
    try { Run-Child $plain ($Action -eq 'StartDev') } finally { Clear-Bytes $plain }
    if ($Action -eq 'CheckLocal') { Write-Output 'PASS: local runtime configuration (offline).' }
    return
  }
  $copy=Recovery-Destination $RecoveryFile
  if ($Action -in 'Provision','Restore' -and [IO.File]::Exists($local)) { throw 'Custody already exists' }
  if ($Action -in 'Provision','Backup' -and [IO.File]::Exists($copy)) { throw 'Recovery copy already exists' }
  if ($Action -eq 'Provision') {
    $k=New-OwnerKey
    try {
      $plain=Make-Payload $k
      try { Save-Portably $copy $plain $k; Recover $copy $k $local } finally { Clear-Bytes $plain }
    } finally { Clear-Bytes $k }
  } else {
    $k=Owner-Key
    try {
      if ($Action -eq 'Restore') { Recover $copy $k $local }
      else {
        $plain=Load-Local $local
        try { Save-Portably $copy $plain $k } finally { Clear-Bytes $plain }
      }
    } finally { Clear-Bytes $k }
  }
  Write-Output 'PASS: encrypted custody operation complete. No database connection.'
} catch {
  # Never surface payloads or raw conversion/cryptographic exceptions.
  if ($Action -eq 'CutoverDev') { throw 'STOP: corte DEV no confirmado; reconciliar los gates. No repetir.' }
  if ($Action -in 'EnableRuntimeLogin','EnableRuntimeLoginAndVerify' -and $_.Exception.Message -cmatch '^CC_DEV_GATE:([a-zA-Z0-9_:]{1,80})$') {
    throw ('STOP: '+$Matches[1]+'. No reintentar sin reconciliar LOGIN.')
  }
  if ($Action -eq 'EnableRuntimeLoginAndVerify') { throw 'STOP: gate combinado no acreditado. No repetir el aprovisionamiento sin verificar el estado.' }
  throw ('STOP: Calendar DEV custody failed ('+$Action+'). No overwrite; check paths, ACL, key and prerequisites.')
}
