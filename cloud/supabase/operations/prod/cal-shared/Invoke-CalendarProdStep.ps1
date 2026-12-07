#requires -Version 7
[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidateSet('Preflight','Install','VerifyOff','ProvisionLogin','Member','Cutover','Expand','Stop','Status','Coverage')][string]$Step,
 [guid]$CalendarOwner=[guid]::Empty,
 [switch]$ValidateOnly
)
$ErrorActionPreference='Stop'
$files=@{Preflight='01-preflight';Install='02-install-off';VerifyOff='03-verify-off';ProvisionLogin='03b-provision';Member='07b-member';Cutover='04-cutover';Expand='05-expand';Stop='06-stop';Status='07-status'}
$dir=Join-Path $PSScriptRoot 'bundle'
$files['Coverage']='08-coverage'
& node (Join-Path $PSScriptRoot 'build.mjs') --check
if ($LASTEXITCODE -ne 0) { throw 'STOP: generated bundle or manifest mismatch.' }
$needsOwner=$Step -in @('Cutover','Expand','Member')
if ($needsOwner -ne ($CalendarOwner -ne [guid]::Empty)) { throw 'STOP: exactly one approved owner is required for Cutover/Expand/Member only.' }
if ($ValidateOnly) { Write-Output "PASS: $Step checked locally; no connection."; return }
$ca=Join-Path $env:LOCALAPPDATA 'Coffeecito/Certificates/PROD/supabase-prod-root.crt'
if (-not (Test-Path -LiteralPath $ca -PathType Leaf)) { throw 'STOP: missing approved public PROD CA.' }
# Fixed, independently documented production Session Pooler; no host or tenant overrides.
$image='public.ecr.aws/supabase/postgres:17.11.0.004'
$argsDocker=@('run','--pull=never','--rm','-it','--mount',"type=bind,source=$dir,target=/release,readonly",
 '--mount',"type=bind,source=$ca,target=/tls/root.crt,readonly",'--env','PGSSLMODE=verify-full',
 '--env','PGSSLROOTCERT=/tls/root.crt','--env','PGCONNECT_TIMEOUT=8','--entrypoint','psql',$image,
 '-X','-W','-h','aws-0-sa-east-1.pooler.supabase.com','-p','5432','-d','postgres','-U','postgres.ppowxoglqspwvsgyxlft','-v','ON_ERROR_STOP=1','-v','VERBOSITY=terse')
if ($needsOwner) { $argsDocker+=@('-v',"calendar_owner=$CalendarOwner") }
$argsDocker+=@('-f',('/release/'+$files[$Step]+'.sql'))
& docker @argsDocker
if ($LASTEXITCODE -ne 0) { throw 'STOP: error or missing receipt. Do not replay writes; reconcile read-only first.' }
