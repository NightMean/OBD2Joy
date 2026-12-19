#requires -Version 7.2
<#
.SYNOPSIS
Back up or restore OBD2Joy updater signing credentials on Windows.
.EXAMPLE
pwsh -File scripts/signing.ps1 Backup -Archive "$HOME/.tauri/OBD2Joy-signing.zip"
.EXAMPLE
pwsh -File scripts/signing.ps1 Restore -Archive "$HOME/.tauri/OBD2Joy-signing.zip"
#>
[CmdletBinding()]
param(
    [Parameter(Position=0)]
    [ValidateSet('Backup','ShowPassword','Check','Restore')]
    [string]$Action,
    [string]$Archive = (Join-Path $HOME '.tauri/OBD2Joy-signing.zip'),
    [string]$KeyDirectory = (Join-Path $HOME '.tauri/obd2joy'),
    [switch]$Help,
    [switch]$Version
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$config = Get-Content -Raw -LiteralPath (Join-Path $root 'src-tauri/tauri.conf.json') | ConvertFrom-Json
if ($Help -or $Version -or !$Action) {
    Write-Output "OBD2Joy signing recovery $($config.version)"
    if (!$Version) {
        Write-Output @"
Usage: pwsh -File scripts/signing.ps1 <action> [-Archive path] [-KeyDirectory path]
  Backup        Save the Tauri-encrypted key and public key without the password.
  ShowPassword  Open the local password window for your password manager.
  Check         Test the ZIP with a password from your password manager.
  Restore       Check the ZIP and create a fresh Windows signing folder.
  -Help         Print help.  -Version prints the project version.
Defaults: $Archive
          $KeyDirectory
Use a trusted checkout. Run npm ci before Backup, Check or Restore.
"@
    }
    return
}
if (!$IsWindows) { throw 'This tool needs Windows DPAPI. See guides/SIGNING.md for other systems.' }
$Archive = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Archive)
$KeyDirectory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($KeyDirectory)
foreach ($path in @($Archive, $KeyDirectory)) {
    if ($path -eq $root -or $path.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Keep all signing files outside the project folder.'
    }
}

function Read-LocalPassword {
    try {
        $protected = Get-Content -Raw -LiteralPath (Join-Path $KeyDirectory 'password.dpapi')
        return ConvertTo-SecureString -String $protected
    } catch { throw 'Use the original Windows account or restore from your backup and password manager.' }
}

function Show-SigningPassword([securestring]$Secret) {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = [Windows.Forms.Form]::new()
    $dialog.Text = 'OBD2Joy updater signing password'
    $dialog.StartPosition = 'CenterScreen'
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.ClientSize = [Drawing.Size]::new(530, 150)
    $info = [Windows.Forms.Label]::new()
    $info.SetBounds(18, 12, 495, 42)
    $info.Text = 'Save this password in your password manager. Keep it separate from the ZIP. Reveal it only in private. Nothing is copied automatically.'
    $field = [Windows.Forms.TextBox]::new()
    $field.SetBounds(18, 60, 490, 28)
    $field.ReadOnly = $true
    $field.UseSystemPasswordChar = $true
    $reveal = [Windows.Forms.CheckBox]::new()
    $reveal.Text = 'Reveal password'
    $reveal.SetBounds(18, 100, 175, 30)
    $reveal.Add_CheckedChanged({
        $field.UseSystemPasswordChar = !$reveal.Checked
        if ($reveal.Checked) { $field.Focus() | Out-Null; $field.SelectAll() }
    })
    $close = [Windows.Forms.Button]::new()
    $close.SetBounds(415, 100, 95, 30)
    $close.Text = 'Close'
    $close.DialogResult = 'Cancel'
    $dialog.CancelButton = $close
    $dialog.Controls.AddRange(@($info,$field,$reveal,$close))
    try {
        $field.Text = [Net.NetworkCredential]::new('', $Secret).Password
        [void]$dialog.ShowDialog()
    } finally { $field.Clear(); $dialog.Dispose() }
}

# The CLI signs a disposable challenge. No secret goes in arguments, logs or the backup instructions.
function Test-SigningCredentials([string]$Directory, [securestring]$Secret) {
    $cli = Join-Path $root 'node_modules/@tauri-apps/cli/tauri.js'
    if (!(Test-Path -LiteralPath $cli)) { throw 'Install the locked Tauri CLI with npm ci.' }
    $public = [IO.File]::ReadAllText((Join-Path $Directory 'updater.key.pub')).Trim()
    if (!$public -or $public -cne $config.plugins.updater.pubkey) {
        throw 'The public key does not match this checkout. Check the backup and project version.'
    }
    if ($Secret.Length -eq 0) { throw 'A signing password is required.' }
    $probe = [IO.Path]::GetTempFileName()
    $proc = [Diagnostics.Process]::new()
    try {
        [IO.File]::WriteAllText($probe, [guid]::NewGuid().ToString())
        $start = $proc.StartInfo
        $start.FileName = (Get-Command node -CommandType Application | Select-Object -First 1).Source
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        $start.RedirectStandardInput = $true
        [void]$start.Environment.Remove('TAURI_SIGNING_PRIVATE_KEY')
        $start.Environment['TAURI_SIGNING_PRIVATE_KEY_PATH'] = Join-Path $Directory 'updater.key'
        $start.Environment['TAURI_SIGNING_PRIVATE_KEY_PASSWORD'] = [Net.NetworkCredential]::new('', $Secret).Password
        foreach ($arg in @($cli,'signer','sign','--app-version',$config.version,$probe)) {
            $start.ArgumentList.Add($arg)
        }
        [void]$proc.Start()
        [void]$start.Environment.Remove('TAURI_SIGNING_PRIVATE_KEY_PASSWORD')
        $proc.StandardInput.Close()
        $out = $proc.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
        $err = $proc.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
        if (!$proc.WaitForExit(30000)) { $proc.Kill($true); throw 'Tauri signing check timed out.' }
        if (!$out.Wait(3000) -or !$err.Wait(3000) -or $proc.ExitCode -ne 0 -or ![IO.File]::Exists("$probe.sig")) {
            throw 'Test signing failed. Check the signing password and key file.'
        }
    } finally {
        $proc.Dispose()
        [IO.File]::Delete($probe)
        [IO.File]::Delete("$probe.sig")
    }
}

$keyNames = @('updater.key','updater.key.pub')
function New-SigningArchive([string]$Destination) {
    if ([IO.File]::Exists($Archive)) { throw 'Backup already exists. Choose a new -Archive path.' }
    $zip = [IO.Compression.ZipFile]::Open($Destination, 'Create')
    try {
        foreach ($name in $keyNames) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $KeyDirectory $name), $name)
        }
        $writer = [IO.StreamWriter]::new($zip.CreateEntry('RECOVERY.txt').Open())
        try {
            $writer.WriteLine('OBD2Joy updater key backup. Keep this archive private.')
            $writer.WriteLine('The key is encrypted by Tauri. The password is in your separate password manager.')
            $writer.WriteLine('Use a trusted OBD2Joy checkout. See guides/SIGNING.md.')
            $writer.WriteLine('Windows with PowerShell 7.2+ and Node.js: run npm ci, then')
            $writer.WriteLine('pwsh -File scripts/signing.ps1 Restore -Archive "<path to this ZIP>"')
            $writer.WriteLine('For Tauri on other systems, use updater.key and the original signing password.')
        } finally { $writer.Dispose() }
    } finally { $zip.Dispose() }
}

function Import-SigningArchive([securestring]$Secret, [bool]$Install, [string]$Source = $Archive) {
    $parent = if ($Install) { [IO.Path]::GetDirectoryName($KeyDirectory) } else { [IO.Path]::GetTempPath() }
    [void][IO.Directory]::CreateDirectory($parent)
    $stage = Join-Path $parent ('obd2joy-recovery-' + [guid]::NewGuid())
    [void](New-Item -ItemType Directory -Path $stage)
    try {
        $acl = Get-Acl -LiteralPath $stage
        $acl.SetAccessRuleProtection($true, $false)
        $user = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($user, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
        Set-Acl -LiteralPath $stage -AclObject $acl
        $zip = [IO.Compression.ZipFile]::OpenRead($Source)
        try {
            foreach ($name in $keyNames) {
                $entry = $zip.GetEntry($name)
                if (!$entry -or $entry.Length -gt 16384 -or $entry.Length -lt 1) {
                    throw "Missing or invalid $name in backup."
                }
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $stage $name))
            }
        } finally { $zip.Dispose() }
        Test-SigningCredentials $stage $Secret
        if ($Install) {
            $protected = ConvertFrom-SecureString -SecureString $Secret
            [IO.File]::WriteAllText((Join-Path $stage 'password.dpapi'), $protected)
            [IO.Directory]::Move($stage, $KeyDirectory)
            Write-Output "Restored signing credentials to $KeyDirectory"
        } else {
            Write-Output 'The archived public key matches this app and Tauri signed a test file.'
        }
    } finally {
        if ([IO.Directory]::Exists($stage)) {
            foreach ($name in $keyNames + 'password.dpapi') { [IO.File]::Delete((Join-Path $stage $name)) }
            [IO.Directory]::Delete($stage)
        }
    }
}

if ($Action -eq 'Restore' -and (Test-Path -LiteralPath $KeyDirectory)) {
    throw 'Signing folder already exists. Use Check to test the backup or specify an unused -KeyDirectory.'
}
if ($Action -in 'Backup','ShowPassword') {
    $secret = Read-LocalPassword
} else {
    if (!(Test-Path -LiteralPath $Archive -PathType Leaf)) { throw "Cannot find backup at $Archive" }
    $secret = Read-Host 'Original Tauri signing password from your password manager' -AsSecureString
}
try {
    switch ($Action) {
        'ShowPassword' { Show-SigningPassword $secret }
        'Backup' {
            $pending = $Archive + '.' + [guid]::NewGuid() + '.tmp'
            try {
                New-SigningArchive $pending
                Import-SigningArchive $secret $false $pending
                [IO.File]::Move($pending, $Archive)
            } finally { [IO.File]::Delete($pending) }
            Write-Output "Copy $Archive off this computer. Use ShowPassword to save the password separately."
        }
        'Check' { Import-SigningArchive $secret $false }
        'Restore' { Import-SigningArchive $secret $true }
    }
} finally { $secret.Dispose() }
