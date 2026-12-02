param([switch]$Startup)
$ErrorActionPreference = 'Stop'
if (-not [Console]::IsOutputRedirected) { throw 'This internal helper requires a private child-process pipe.' }
$projectRoot = [IO.Directory]::GetParent($PSScriptRoot).FullName
$secretFile = [IO.Path]::Combine($projectRoot,'private/runtime/ngrok-secret/authtoken.dpapi')
$pointer = [IntPtr]::Zero
$secure = $null
try {
    Import-Module ([IO.Path]::Combine($PSHOME,'Modules','Microsoft.PowerShell.Security','Microsoft.PowerShell.Security.psd1')) -ErrorAction Stop
    if ($Startup) {
        Add-Type -AssemblyName System.Security
        $protectedFile = [IO.Path]::Combine($projectRoot,'private/runtime/windows-startup/authtoken.dpapi')
        $encrypted = [IO.File]::ReadAllBytes($protectedFile)
        $bytes = [Security.Cryptography.ProtectedData]::Unprotect($encrypted, $null, 'LocalMachine')
        try { [Console]::Out.Write([Text.Encoding]::ASCII.GetString($bytes)) }
        finally { [Array]::Clear($bytes, 0, $bytes.Length) }
        return
    }
    $secure = ConvertTo-SecureString -String ([IO.File]::ReadAllText($secretFile))
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer))
} catch {
    [Console]::Error.WriteLine('Unable to decrypt the ngrok key for this Windows user.')
    exit 1
} finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($null -ne $secure) { $secure.Dispose() }
}
