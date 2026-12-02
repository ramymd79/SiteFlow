param([Parameter(Mandatory)][ValidateSet('App','Link')][string]$Component)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $root 'private\runtime'
$logs = Join-Path $runtime 'logs'
$node = Join-Path $runtime 'tools\node24\node.exe'
$log = Join-Path $logs "startup-$Component.log"

function Write-StartupLog([string]$Message) {
    if ([IO.File]::Exists($log) -and [IO.FileInfo]::new($log).Length -gt 262144) {
        [IO.File]::Copy($log, "$log.previous", $true)
        [IO.File]::WriteAllText($log, '')
    }
    [IO.File]::AppendAllText($log, ('{0:o} {1}' -f [DateTime]::UtcNow, $Message) + [Environment]::NewLine)
}

# Closing the worker's job also stops all descendants, including ngrok.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class SiteFlowStartupJob {
    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinimumWorkingSet, MaximumWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimits {
        public BasicLimits Basic;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, IntPtr name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int infoClass,
        ref ExtendedLimits limits, int size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    [StructLayout(LayoutKind.Sequential)]
    private struct PowerStatus {
        public byte ACLineStatus, BatteryFlag, BatteryLifePercent, SystemStatusFlag;
        public uint BatteryLifeTime, BatteryFullLifeTime;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetSystemPowerStatus(out PowerStatus status);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint SetThreadExecutionState(uint flags);

    public static string RefreshPowerRequest() {
        const uint Continuous = 0x80000000;
        const uint SystemRequired = 0x00000001;
        PowerStatus status;
        bool known = GetSystemPowerStatus(out status);
        bool onAC = known && status.ACLineStatus == 1;
        if (SetThreadExecutionState(Continuous | (onAC ? SystemRequired : 0)) == 0)
            return "power request unavailable";
        return onAC ? "prevent idle sleep on AC" : "use normal battery power policy";
    }

    public static void ContainCurrentProcess() {
        IntPtr job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
        if (job == IntPtr.Zero) throw new Win32Exception();
        var limits = new ExtendedLimits();
        limits.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (!SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)) ||
            !AssignProcessToJobObject(job, GetCurrentProcess())) {
            var error = new Win32Exception();
            CloseHandle(job);
            throw error;
        }
        // The non-inheritable handle stays open until this worker exits.
    }
}
'@

function Test-AppHealth {
    try {
        $request = [Net.HttpWebRequest]::Create("http://127.0.0.1:$($configuration.port)/health")
        $request.Proxy = $null
        $request.Host = ([Uri]$configuration.origin).Authority
        $request.Headers.Add('x-forwarded-proto', 'https')
        $request.Timeout = 2000
        $request.ReadWriteTimeout = 2000
        $response = $request.GetResponse()
        try {
            $reader = [IO.StreamReader]::new($response.GetResponseStream())
            try { return ([int]$response.StatusCode -eq 200 -and ($reader.ReadToEnd() | ConvertFrom-Json).ok -eq $true) }
            finally { $reader.Dispose() }
        } finally { $response.Dispose() }
    } catch { return $false }
}

try {
    [SiteFlowStartupJob]::ContainCurrentProcess()
    Write-StartupLog "Worker started ($PID)."
    $configuration = Get-Content -LiteralPath (Join-Path $runtime 'config.json') -Raw | ConvertFrom-Json
    if ($Component -eq 'App') {
        & $node (Join-Path $PSScriptRoot 'recover-lock.mjs') | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Database lease recovery refused.' }
        $workerScript = 'runtime.mjs'
        $workerArguments = @()
    } else {
        $workerScript = 'stable-link.mjs'
        $workerArguments = @('--windows-startup')
    }
    $arguments = @('"' + (Join-Path $PSScriptRoot $workerScript) + '"') + $workerArguments
    $child = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $root -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs "startup-$Component.stdout.log") -RedirectStandardError (Join-Path $logs "startup-$Component.stderr.log")
    Write-StartupLog "Child started ($($child.Id))."
    if ($Component -eq 'Link') {
        $child.WaitForExit()
    } else {
        $powerRequest = [SiteFlowStartupJob]::RefreshPowerRequest()
        Write-StartupLog "Power: $powerRequest."
        $failed = 0
        while (-not $child.WaitForExit(5000)) {
            $power = [SiteFlowStartupJob]::RefreshPowerRequest()
            if ($power -ne $powerRequest) {
                $powerRequest = $power
                Write-StartupLog "Power: $powerRequest."
            }
            if (Test-AppHealth) { $failed = 0 }
            else { $failed++ }
            if ($failed -ge 5) { throw 'Backend did not answer five consecutive local health checks.' }
        }
    }
    Write-StartupLog "Child exited ($($child.ExitCode))."
} catch {
    Write-StartupLog "Worker failed ($($_.Exception.Message))."
}
# Task Scheduler restarts the worker even when its child exited cleanly.
exit 1
