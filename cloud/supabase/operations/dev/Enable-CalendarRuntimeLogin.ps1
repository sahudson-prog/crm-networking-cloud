#requires -Version 7.4
[CmdletBinding(DefaultParameterSetName='Provision')]
param([Parameter(Mandatory,ParameterSetName='Provision')][securestring]$RuntimePassword,
      [Parameter(ParameterSetName='Provision')][switch]$VerifyRuntime,
      [Parameter(Mandatory,ParameterSetName='Network')][switch]$CheckRouteOnly)
$ErrorActionPreference='Stop'
function Stop-Gate([string]$reason) {
  # Only locally defined codes may cross the vault boundary. Never surface raw stderr.
  throw [InvalidOperationException]::new("CC_DEV_GATE:$reason")
}
function Get-PsqlFailure([int]$code,[string]$detail) {
  if ($code -in 125,126,127) { return 'docker_client_start' }
  if ($detail -match '\b(CC_[A-Z_]+)\b' -and $Matches[1] -cin 'CC_ADMIN','CC_ADMIN_OPTION','CC_SCRAM','CC_GATE','CC_ROLE_ABSENT','CC_ALREADY_LOGIN','CC_ROLE_CONTRACT','CC_POST') { return $Matches[1] }
  switch -Regex ($detail) {
    'could not translate host name|Name does not resolve|Name or service not known|Temporary failure in name resolution' { return 'dns' }
    'Network is unreachable|No route to host' { return 'route' }
    'Connection refused' { return 'tcp_refused' }
    'certificate verify failed|does not match host name|SSL error|root certificate|TLS handshake' { return 'tls' }
    'tenant or user not found' { return 'pooler_tenant' }
    'password authentication failed|28P01|no password supplied' { return 'admin_auth' }
    'no pg_hba.conf entry' { return 'server_access_policy' }
    'permission denied|must have|42501' { return 'admin_privilege' }
    'lock timeout|55P03' { return 'lock_timeout' }
    'statement timeout|57014' { return 'statement_timeout' }
    'timeout expired|timed out' { return 'connection_timeout' }
    'does not exist|undefined_' { return 'missing_dependency' }
    default { return 'unclassified' }
  }
}
$transport=& (Join-Path $PSScriptRoot 'Get-CalendarDevTransport.ps1')
$project=$transport.Project; $endpoint=$transport.Endpoint; $pem=$transport.Ca
$user="postgres.$project"

$engine='npipe:////./pipe/dockerDesktopLinuxEngine'
$docker=(Get-Command docker.exe -CommandType Application).Source
$image=& $docker --host $engine image inspect --format '{{.Id}}' public.ecr.aws/supabase/postgres:17.11.0.004 2>$null
if ($LASTEXITCODE -ne 0 -or $image -cnotmatch '^sha256:[a-f0-9]{64}$') { Stop-Gate 'docker_image' }

# Both processes must reach the endpoint: the administrator runs in Docker, pg in Windows.
function Test-CalendarRoute([string]$target) {
  $socket=[Net.Sockets.TcpClient]::new()
  try {
    $cancel=[Threading.CancellationTokenSource]::new(5000)
    try { $null=$socket.ConnectAsync($target,5432,$cancel.Token).AsTask().GetAwaiter().GetResult() }
    finally { $cancel.Dispose() }
  } catch { return 'windows_dns_tcp' } finally { $socket.Dispose() }
  $pi=[Diagnostics.ProcessStartInfo]::new($docker)
  $pi.UseShellExecute=$false; $pi.RedirectStandardError=$true; $pi.RedirectStandardOutput=$true
  $pi.RedirectStandardInput=$true; $pi.StandardInputEncoding=[Text.UTF8Encoding]::new($false)
  # A libpq password challenge follows verified TLS. No password source and no SQL.
  $probe=@'
set -eu
umask 077
IFS= read -r ca
printf '%s' "$ca" | base64 -d >/tmp/probe-ca.crt
if timeout 10 env -i PATH="$PATH" HOME=/nonexistent LC_ALL=C PGHOST="$1" PGPORT=5432 PGDATABASE=postgres PGUSER="$2" PGPASSFILE=/dev/null PGSSLMODE=verify-full PGSSLROOTCERT=/tmp/probe-ca.crt PGSSLMINPROTOCOLVERSION=TLSv1.2 PGGSSENCMODE=disable PGCONNECT_TIMEOUT=6 psql -X -w -c '\q' </dev/null >/dev/null 2>/tmp/diagnostic; then
  exit 20
else
  code=$?
  if [ "$code" = 2 ] && grep -Fq 'fe_sendauth: no password supplied' /tmp/diagnostic; then exit 0; fi
  cat /tmp/diagnostic >&2
  exit "$code"
fi
'@
  foreach ($arg in @('--host',$engine,'run','--pull=never','--rm','-i','--log-driver=none','--read-only','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=2m','--cap-drop=ALL','--security-opt=no-new-privileges','--entrypoint','/bin/bash',$image,
      '-c',$probe.Replace([string][char]13,''),'probe',$target,$user)) { $pi.ArgumentList.Add($arg) }
  $child=[Diagnostics.Process]::Start($pi)
  try {
    $e=$child.StandardError.ReadToEndAsync(); $o=$child.StandardOutput.ReadToEndAsync()
    $child.StandardInput.NewLine=[string][char]10
    $child.StandardInput.WriteLine([Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($pem)))
    $child.StandardInput.Close()
    $child.WaitForExit(); $null=$o.GetAwaiter().GetResult()
    if ($child.ExitCode -ne 0) {
      if ($child.ExitCode -eq 20) { return 'docker_unexpected_passwordless_access' }
      if ($child.ExitCode -eq 124) { return 'docker_tcp_timeout' }
      return ('docker_'+(Get-PsqlFailure $child.ExitCode ($e.GetAwaiter().GetResult())))
    }
    return 'ready'
  } finally { $child.Dispose() }
}
$route=Test-CalendarRoute $endpoint
if ($route -ne 'ready') { Stop-Gate $route }
if ($CheckRouteOnly) { Write-Output 'PASS: Windows TCP, libpq TLS verify-full y desafio administrativo DEV; sin contrasena ni SQL.'; return }

# Session pooler pins the tenant via the fixed admin username; never accept a DSN or arbitrary route.
$bootstrap=@'
set -eu
umask 077
IFS= read -r ca
printf '%s' "$ca" | base64 -d > /tmp/dev-ca.crt
IFS= read -r admin
host=$1
user=$2
shift 2
export PGPASSWORD="$admin"
unset admin
export PGHOST="$host" PGUSER="$user" PGPORT=5432 PGDATABASE=postgres PGSSLMODE=verify-full PGSSLROOTCERT=/tmp/dev-ca.crt PGCONNECT_TIMEOUT=8 PGSSLMINPROTOCOLVERSION=TLSv1.2 PGGSSENCMODE=disable
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLNEGOTIATION
exec psql -X -qAtw -v ON_ERROR_STOP=1 "$@"
'@
$bootstrap=$bootstrap.Replace([string][char]13,'')
$roleGuard=@'
select 1 from pg_catalog.pg_roles r where r.rolname='cc_calendar_runtime'
and not (r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolinherit or r.rolreplication or r.rolbypassrls)
and r.rolvaliduntil is null and r.rolconnlimit=-1
and not exists(select from pg_catalog.pg_auth_members m where m.member=r.oid or (m.roleid=r.oid and m.member<>'postgres'::regrole))
and has_schema_privilege(r.oid,'shared_calendar_v1','USAGE')
and has_function_privilege(r.oid,'shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
'@
$pre=@'
begin;
set local search_path=pg_catalog;
set local statement_timeout='15s';
set local lock_timeout='4s';
set local idle_in_transaction_session_timeout='45s';
set local password_encryption='scram-sha-256';
do $guard$
begin
  if current_user<>'postgres' or session_user<>current_user or current_database()<>'postgres' then raise exception 'CC_ADMIN'; end if;
  if current_setting('password_encryption')<>'scram-sha-256' then raise exception 'CC_SCRAM'; end if;
  if not exists(select from shared_calendar_v1.gate where singleton and not manual_engine and not v2_retired for share) then raise exception 'CC_GATE'; end if;
  if to_regrole('cc_calendar_runtime') is null then raise exception 'CC_ROLE_ABSENT'; end if;
  if (select rolcanlogin from pg_roles where rolname='cc_calendar_runtime') then raise exception 'CC_ALREADY_LOGIN'; end if;
  if not exists(ROLE_GUARD and not r.rolcanlogin) then raise exception 'CC_ROLE_CONTRACT'; end if;
  if not exists(select from pg_roles where rolname=current_user and (rolsuper or
     (rolcreaterole and (current_setting('server_version_num')::int<160000 or pg_has_role(oid,'cc_calendar_runtime'::regrole,'MEMBER WITH ADMIN OPTION')))))
  then raise exception 'CC_ADMIN_OPTION'; end if;
end $guard$;
select 'CC_PRE_OK';
'@
$pre=$pre.Replace('ROLE_GUARD',$roleGuard)
$check="exists($roleGuard and r.rolcanlogin) and exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manual_engine)"
$post='do $guard$ begin if not ('+$check+') then raise exception ''CC_POST''; end if; end $guard$;'
$pi=[Diagnostics.ProcessStartInfo]::new($docker)
$pi.UseShellExecute=$false
$pi.RedirectStandardInput=$true; $pi.RedirectStandardOutput=$true; $pi.RedirectStandardError=$true
$pi.StandardInputEncoding=[Text.UTF8Encoding]::new($false)
foreach ($arg in @('--host',$engine,'run','--pull=never','--rm','-i','--log-driver=none','--read-only','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=2m','--cap-drop=ALL','--security-opt=no-new-privileges','--entrypoint','/bin/bash',$image,'-c',$bootstrap,'dev-admin',$endpoint,$user,
    '-c',$pre,'-c','\password cc_calendar_runtime','-c','ALTER ROLE cc_calendar_runtime LOGIN','-c',$post,'-c','COMMIT','-c',"select 'CC_LOGIN_CONFIRMED' where $check")) {
  $pi.ArgumentList.Add($arg)
}
function Invoke-RuntimeProbe([string]$mode) {
  $node=[Diagnostics.ProcessStartInfo]::new((Get-Command node -CommandType Application | Select-Object -First 1).Source)
  $node.UseShellExecute=$false
  $node.WorkingDirectory=(Resolve-Path (Join-Path $PSScriptRoot '../../../web')).Path
  foreach ($arg in @('--disable-warning=ExperimentalWarning','--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','--experimental-strip-types','scripts/checkCalendarDevLogin.mjs',$mode)) { $node.ArgumentList.Add($arg) }
  $node.Environment['NEXT_PUBLIC_SUPABASE_URL']="https://$project.supabase.co"
  $node.Environment['SHARED_CALENDAR_DB_HOST']=$endpoint
  $node.Environment['SHARED_CALENDAR_DB_PORT']='5432'
  $node.Environment['SHARED_CALENDAR_DB_CA_PEM']=$pem
  $node.Environment['SHARED_CALENDAR_DB_PASSWORD']=[Net.NetworkCredential]::new('',$RuntimePassword).Password
  $node.RedirectStandardOutput=$true; $node.RedirectStandardError=$true
  $child=[Diagnostics.Process]::Start($node)
  try {
    $o=$child.StandardOutput.ReadToEndAsync(); $e=$child.StandardError.ReadToEndAsync()
    $child.WaitForExit()
    $null=$e.GetAwaiter().GetResult()
    $message=$o.GetAwaiter().GetResult().Trim()
    if ($child.ExitCode -ne 0 -or $message -cne "OK:$mode") {
      $reason=if ($message -cmatch '^FAIL:([A-Z_0-9]{1,40})$') { $Matches[1] } else { 'unclassified' }
      Stop-Gate ("node_"+$mode+':'+$reason)
    }
  } finally { $child.Dispose() }
}
if ($VerifyRuntime) { Invoke-RuntimeProbe 'prepare' }
$admin=Read-Host 'Contrasena de base de datos del administrador postgres DEV (oculta; no es la clave de recuperacion)' -AsSecureString
try {
  $a=[Net.NetworkCredential]::new('',$admin).Password
  $r=[Net.NetworkCredential]::new('',$RuntimePassword).Password
  if (!$a -or $a -match '[\r\n\x00]' -or $r -cnotmatch '^[A-Za-z0-9+/]{43}=$') { throw 'Formato no admitido' }
  $proc=[Diagnostics.Process]::Start($pi)
  try {
    $out=$proc.StandardOutput.ReadToEndAsync(); $err=$proc.StandardError.ReadToEndAsync()
    $proc.StandardInput.NewLine=[string][char]10
    $proc.StandardInput.WriteLine([Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($pem)))
    $proc.StandardInput.WriteLine($a)
    $proc.StandardInput.WriteLine($r); $proc.StandardInput.WriteLine($r)
    $proc.StandardInput.Close()
    $proc.WaitForExit()
    $lines=$out.GetAwaiter().GetResult() -split '\r?\n'
    $detail=$err.GetAwaiter().GetResult()
    if ($proc.ExitCode -ne 0 -or $lines -cnotcontains 'CC_LOGIN_CONFIRMED') {
      $stage=if ($lines -ccontains 'CC_PRE_OK') {'after_precondition'} else {'before_marker'}
      Stop-Gate ($stage+':'+(Get-PsqlFailure $proc.ExitCode $detail))
    }
    if (!$VerifyRuntime) { Write-Output 'PASS: cc_calendar_runtime LOGIN confirmado; v2_retired=false, manual_engine=false. Sin conexion como runtime.' }
  } finally { $proc.Dispose() }
} finally { $a=$null; $r=$null; $admin.Dispose() }
if ($VerifyRuntime) {
  try { Invoke-RuntimeProbe 'identity' }
  catch {
    Write-Output 'STOP: LOGIN ya confirmado; smoke TLS/identidad no acreditado. No repetir el aprovisionamiento.'
    throw
  }
  Write-Output 'PASS: LOGIN y TLS/identidad cc_calendar_runtime confirmados en DEV; Calendar V2 vigente, motor OFF.'
}
