#Requires -Version 7
[CmdletBinding()]
param([switch]$ContractsOnly, [switch]$AcceptTemporalRestart, [switch]$AcceptCredentialRenewal)
if ($ContractsOnly -and ($AcceptTemporalRestart -or $AcceptCredentialRenewal)) { throw 'ContractsOnly and AcceptTemporalRestart cannot be combined.' }
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Push-Location (Join-Path $PSScriptRoot '..')
try {
    pnpm install --frozen-lockfile
    pnpm test:contract
    if ($ContractsOnly) { return }
    if ($env:DOCKER_HOST -or $env:DOCKER_CONTEXT -or (docker context show).Trim() -ne 'desktop-linux' -or (docker info --format '{{.OperatingSystem}}').Trim() -notmatch 'Docker Desktop') { throw 'Docker Desktop Linux engine required.' }
    $owner = 'temporal-gateway-test'
    $root = Join-Path $env:LOCALAPPDATA 'NuxtLayers/development/temporal-security/consumers'
    $values = @{ TG_OWNER = $owner }
    foreach ($role in @('reader','writer','worker')) {
        $dir = Join-Path $root "$owner-$role"
        foreach ($name in @('connection.json','ca.crt','client.crt','client.key','token.jwt')) {
            if (-not (Test-Path -LiteralPath (Join-Path $dir $name) -PathType Leaf)) { throw "Missing provisioned $role consumer file: $name" }
        }
        $values["TG_$($role.ToUpperInvariant())_DIR"] = $dir
    }
    $previous = @{}
    try {
        foreach ($key in $values.Keys) {
            $previous[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
            [Environment]::SetEnvironmentVariable($key,$values[$key],'Process')
        }
        if ($AcceptTemporalRestart) {
            $previous['TG_ACCEPT_TEMPORAL_RESTART'] = [Environment]::GetEnvironmentVariable('TG_ACCEPT_TEMPORAL_RESTART','Process')
            $env:TG_ACCEPT_TEMPORAL_RESTART = 'yes'
        } else {
            $previous['TG_ACCEPT_TEMPORAL_RESTART'] = [Environment]::GetEnvironmentVariable('TG_ACCEPT_TEMPORAL_RESTART','Process')
            Remove-Item Env:TG_ACCEPT_TEMPORAL_RESTART -ErrorAction SilentlyContinue
        }
        $previous['TG_ACCEPT_CREDENTIAL_RENEWAL'] = [Environment]::GetEnvironmentVariable('TG_ACCEPT_CREDENTIAL_RENEWAL','Process')
        if ($AcceptCredentialRenewal) { $env:TG_ACCEPT_CREDENTIAL_RENEWAL = 'yes' } else { Remove-Item Env:TG_ACCEPT_CREDENTIAL_RENEWAL -ErrorAction SilentlyContinue }
        pnpm test:temporal
    } finally {
        foreach ($key in $previous.Keys) { [Environment]::SetEnvironmentVariable($key,$previous[$key],'Process') }
    }
} finally { Pop-Location }
