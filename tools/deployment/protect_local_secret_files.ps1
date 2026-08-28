param(
    [string[]]$Paths = @(".env", ".env.docker", "compose.env"),
    [string]$AllowedRoot = "",
    [switch]$RequireAll
)

$ErrorActionPreference = "Stop"
$workspaceRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$root = if ([string]::IsNullOrWhiteSpace($AllowedRoot)) {
    $workspaceRoot
} else {
    [IO.Path]::GetFullPath($AllowedRoot)
}
$pathRoot = [IO.Path]::GetPathRoot($root)
if ([string]::Equals($root.TrimEnd([IO.Path]::DirectorySeparatorChar), $pathRoot.TrimEnd([IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to use a filesystem root as the secret ACL boundary: $root"
}

function Protect-FileForCurrentUser {
    param([string]$Path)

    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $account = [System.Security.Principal.NTAccount]::new($identity)
    $current = Get-Acl -LiteralPath $Path
    $currentRules = @($current.Access)
    $isCompliant = $current.AreAccessRulesProtected `
        -and [string]::Equals($current.Owner, $identity, [StringComparison]::OrdinalIgnoreCase) `
        -and $currentRules.Count -eq 1 `
        -and [string]::Equals([string]$currentRules[0].IdentityReference, $identity, [StringComparison]::OrdinalIgnoreCase) `
        -and $currentRules[0].AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow `
        -and -not $currentRules[0].IsInherited `
        -and (($currentRules[0].FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::FullControl) -eq [System.Security.AccessControl.FileSystemRights]::FullControl)
    if ($isCompliant) {
        return
    }
    $security = [System.Security.AccessControl.FileSecurity]::new()
    $security.SetAccessRuleProtection($true, $false)
    $security.SetOwner($account)
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $account,
        [System.Security.AccessControl.FileSystemRights]::FullControl,
        [System.Security.AccessControl.InheritanceFlags]::None,
        [System.Security.AccessControl.PropagationFlags]::None,
        [System.Security.AccessControl.AccessControlType]::Allow
    )
    $security.SetAccessRule($rule)
    Set-Acl -LiteralPath $Path -AclObject $security
}

foreach ($requestedPath in $Paths) {
    $resolvedPath = if ([IO.Path]::IsPathRooted($requestedPath)) {
        [IO.Path]::GetFullPath($requestedPath)
    } else {
        [IO.Path]::GetFullPath((Join-Path $root $requestedPath))
    }
    if (-not $resolvedPath.StartsWith("$root$([IO.Path]::DirectorySeparatorChar)", [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to change ACL outside the allowed root: $resolvedPath"
    }
    if (-not (Test-Path -LiteralPath $resolvedPath -PathType Leaf)) {
        if ($RequireAll) {
            throw "Required local secret file is missing: $resolvedPath"
        }
        Write-Host "[foundry-secrets] skipped missing $requestedPath"
        continue
    }
    Protect-FileForCurrentUser -Path $resolvedPath
    Write-Host "[foundry-secrets] protected $requestedPath for the current Windows user"
}
