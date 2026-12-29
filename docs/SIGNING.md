# Recover the OBD2Joy updater key

Keep two things in separate secure locations.

1. Copy `OBD2Joy-signing.zip` to an encrypted backup drive or secure vault that survives loss of this computer. The archive contains the encrypted Tauri private key, the public key and recovery instructions. The ZIP container itself has no password.
2. Save the original Tauri signing password in a password manager you can open on another computer. Never put it in a ticket, repository, chat, shell argument or screenshot.

The [Tauri updater](https://v2.tauri.app/plugin/updater/) needs the original private key to sign updates for existing installations. The matching public key is in [tauri.conf.json](../src-tauri/tauri.conf.json). Windows normally ties [DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) to your account and computer. A copy of `password.dpapi` alone cannot serve as a portable password backup.

## Before moving computers

Use a trusted checkout on the original Windows account. Run these commands from the repository root in PowerShell 7.2 or newer. The password viewer needs no npm installation.

```powershell
pwsh -File scripts/signing.ps1 ShowPassword
```

In private, select **Reveal password**. Store the complete value in your password manager and close the window. The tool does not copy it automatically. If you use the clipboard, clear its history afterward.

For the other commands, install Node.js and run `npm ci` in the trusted checkout. If you do not have a ZIP yet, create one with the following command.

```powershell
pwsh -File scripts/signing.ps1 Backup
```

The default source is `$HOME/.tauri/obd2joy`. The default archive is `$HOME/.tauri/OBD2Joy-signing.zip`. Use `-Archive` to choose another file outside the repository. Backup refuses to replace an existing file.

**Before wiping the old computer**, test the copy from your backup drive. Supply the password from your password manager at the hidden prompt. Replace the sample path below.

```powershell
pwsh -File scripts/signing.ps1 Check -Archive "<path to OBD2Joy-signing.zip>"
```

Check compares the archived public key with the configured updater key and uses the archived private key to sign a temporary test file. It leaves the installed keys unchanged.

## Restore on Windows

Install PowerShell 7.2 or newer and Node.js. In a trusted OBD2Joy checkout, run the following commands.

```powershell
npm ci
pwsh -File scripts/signing.ps1 Restore -Archive "<path to OBD2Joy-signing.zip>"
```

Enter the original password at the prompt. Restore checks the backup, writes a new DPAPI file for your current Windows account and installs the key pair. It refuses to overwrite an existing folder. Use `-KeyDirectory` for an alternate empty destination that does not yet exist.

## Releases and other operating systems

The manual release job uses GitHub Actions secrets. Moving computers does not change those secrets. [GitHub does not return their values](https://docs.github.com/en/rest/actions/secrets#get-a-repository-secret). If the secrets need to be recreated, set `TAURI_SIGNING_PRIVATE_KEY` to the contents of `updater.key` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to the password from your password manager. Use the repository's Actions secrets settings. Never commit either value.

On Linux or macOS, extract the key files privately. For local Tauri builds use the encrypted key file path for `TAURI_SIGNING_PRIVATE_KEY` and supply the password through a secret manager. Windows DPAPI is unnecessary there.

If a check fails, keep the old computer and all backup copies intact. Check the selected file, password and project version. Do not generate a replacement signing key to fix a recovery failure.
