#v1.0 2026.11.16 22:54
#
# Installs ego lite only when it is missing, then starts onboarding.
# An existing installation is left unchanged and its ego-browser path is
# printed. The script takes no arguments; run ego-browser for commands.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
#
# It also runs through Invoke-Expression, as in irm <url> | iex. Typed into
# an open window, it leaves the window open and puts the exit code in
# $LASTEXITCODE. Normal completion leaves $? True; version and language-mode
# precondition failures throw. A one-shot powershell -Command, or a powershell
# that reads commands from a pipe, exits with the code.
#
# Installing usually raises a User Account Control prompt that the user has
# to answer. Started from a background process, such as an agent's shell,
# the prompt can open behind other windows or only flash on the taskbar, so
# tell the user to look for it; the script reminds them while it waits.
#
# Diagnostics go to the process's stderr, not to PowerShell's error stream:
# inside a PowerShell session, 2> does not capture them, so run a separate
# powershell to log them. stdout carries only ego-browser's own output.
# Exit codes: 0 when ego lite was already installed, otherwise the exit code
# of ego-browser onboarding after a successful install. Script errors exit
# with 1. A failing installer's code is passed on unless its low 8 bits are
# 0, which Git Bash would report as success, in which case the script exits
# with 1. The full code is always in the "error:" line on stderr.
#
# Keep this file ASCII-only for Windows PowerShell 5.1 without a BOM.

# Everything runs in a script block. Through Invoke-Expression this script
# shares the caller's scope, and in a window that stays open its functions,
# variables and preferences must not outlive it.
& {
  $SetupUrlX64 = 'https://cdn.ego.app/setup/windows/x64/egoliteSetup.exe'
  # Arm64 currently uses the x64 installer.
  $SetupUrlArm64 = $SetupUrlX64
  $DownloadPageUrl = 'https://lite.ego.app/'
  # The O= field of the code signing certificate's subject.
  $SignerPattern = '(?:^|,\s*)O="?CITRO LABS PTE\. LIMITED"?(?:,|$)'
  $AppGuid = '{712B23BF-E734-4038-BE42-D5736B6D9570}'
  $ProductPath = 'Citro Labs\ego lite\Application'
  $BrowserExeName = 'ego.exe'
  $CliExeName = 'ego-browser.exe'
  # The updater exits with this code when another installation holds its
  # setup lock.
  $SetupLockedExitCode = 75075
  # The updater could not register itself with its service.
  $SetupRegistrationFailedExitCode = 75003
  $MinimumWindowsMajorVersion = 10
  $ExitCodeKey = 'install.ps1 exit code'

  if ($PSVersionTable.PSVersion -lt [version]'5.1') {
    $global:LASTEXITCODE = 1
    throw ('install.ps1 requires PowerShell 5.1 or later. Update PowerShell ' +
           'or download the official installer from ' + $DownloadPageUrl)
  }

  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $ScriptArgs = @($args)

  if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    $global:LASTEXITCODE = 1
    throw ('install.ps1 needs the FullLanguage mode of PowerShell. Install ' +
           'ego lite from ' + $DownloadPageUrl + ' instead.')
  }

  # A redirected stderr is read by programs, which expect the UTF-8 that
  # ego-browser also writes; the console code page would garble non-ASCII
  # paths such as a Chinese user name.
  $StderrWriter = $null
  if ([Console]::IsErrorRedirected) {
    $utf8 = New-Object System.Text.UTF8Encoding $false
    $StderrWriter = New-Object System.IO.StreamWriter(
        [Console]::OpenStandardError(), $utf8)
    $StderrWriter.AutoFlush = $true
  }

  # Diagnostics always use process stderr, which the terminal shows by default.
  function Write-Log([string]$Message) {
    if ($StderrWriter) {
      $StderrWriter.WriteLine($Message)
    } else {
      [Console]::Error.WriteLine($Message)
    }
  }

  # exit would end a whole PowerShell session that runs this script through
  # Invoke-Expression, so unwind to the end of the script instead, which
  # decides how to finish.
  function Stop-Script([string]$Message, [int]$ExitCode = 1) {
    Write-Log ('error: ' + $Message)
    $unwind = New-Object System.Exception $Message
    $unwind.Data[$ExitCodeKey] = $ExitCode
    throw $unwind
  }

  function Get-RegistryValue([string]$Hive, [string]$View, [string]$SubKey,
                             [string]$Name) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($Hive, $View)
    try {
      $key = $base.OpenSubKey($SubKey)
      if ($null -eq $key) {
        return $null
      }
      try {
        return $key.GetValue($Name)
      } finally {
        $key.Close()
      }
    } finally {
      $base.Close()
    }
  }

  function Get-FileVersion([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
      return $null
    }
    $info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($Path)
    if (-not ($info.FileMajorPart -or $info.FileMinorPart -or
              $info.FileBuildPart -or $info.FilePrivatePart)) {
      return $null
    }
    return ('{0}.{1}.{2}.{3}' -f $info.FileMajorPart, $info.FileMinorPart,
            $info.FileBuildPart, $info.FilePrivatePart)
  }

  function Find-InstallDirectory {
    $levels = @(
      @{ Hive = 'LocalMachine'; View = 'Registry32';
         Roots = @($env:ProgramW6432,
                   [Environment]::GetFolderPath('ProgramFiles'),
                   [Environment]::GetFolderPath('ProgramFilesX86')) },
      @{ Hive = 'CurrentUser'; View = 'Default';
         Roots = @([Environment]::GetFolderPath('LocalApplicationData')) }
    )
    foreach ($level in $levels) {
      $uninstall = Get-RegistryValue $level.Hive $level.View `
          "SOFTWARE\Citro Labs\Update\ClientState\$AppGuid" 'UninstallString'
      $dirs = New-Object 'System.Collections.Generic.List[string]'
      # UninstallString is <Application>\<version>\Installer\setup.exe.
      if ($uninstall) {
        try {
          $setupPath = ([string]$uninstall).Trim().Trim('"')
          $dirs.Add([IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName(
              [IO.Path]::GetDirectoryName($setupPath))))
        } catch {
        }
      }
      foreach ($root in $level.Roots) {
        if ($root) {
          $dirs.Add((Join-Path $root $ProductPath))
        }
      }
      foreach ($dir in $dirs) {
        if (-not $dir) {
          continue
        }
        # Join-Path fails on a missing drive, which a stale value can name.
        $browser = [IO.Path]::Combine($dir, $BrowserExeName)
        if (Test-Path -LiteralPath $browser -PathType Leaf) {
          return $dir
        }
      }
    }
    return $null
  }

  # ego-browser ships in the version directory of the installed browser.
  function Get-CliPath([string]$ApplicationDir) {
    $version = Get-FileVersion (Join-Path $ApplicationDir $BrowserExeName)
    if (-not $version) {
      return $null
    }
    $cli = Join-Path (Join-Path $ApplicationDir $version) $CliExeName
    if (Test-Path -LiteralPath $cli -PathType Leaf) {
      return $cli
    }
    return $null
  }

  function Write-CliUsage([string]$Cli, [bool]$ShowOnboardingNotice = $true) {
    if ($ShowOnboardingNotice) {
      Write-Log 'Complete onboarding before using ego-browser.'
    }
    Write-Log 'Use either option below:'
    Write-Log ('Current terminal: run ego-browser using the full path "{0}".' -f
               $Cli)
    Write-Log 'New terminal: run ego-browser.exe directly.'
  }

  function Start-Onboarding([string]$ApplicationDir, [bool]$Elevated) {
    $cli = Get-CliPath $ApplicationDir
    if (-not $cli) {
      Stop-Script ('ego lite was installed in "' + $ApplicationDir + '", but ' +
                   'its ego-browser was not found.')
    }

    Write-Log 'Starting ego lite onboarding ...'
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $cli
    $startInfo.Arguments = 'onboarding'
    $startInfo.UseShellExecute = $false
    $process = [System.Diagnostics.Process]::Start($startInfo)
    try {
      $process.WaitForExit()
      $exitCode = $process.ExitCode
    } finally {
      $process.Dispose()
    }
    if ($exitCode -ne 0) {
      $where = ''
      if ($Elevated) {
        $where = ' from a terminal that is not elevated'
      }
      Write-Log (('error: ego lite was installed, but onboarding exited with ' +
                  'code {0}. Retry{1} using the command for your shell:') -f
                 $exitCode, $where)
      Write-Log ('cmd: "{0}" onboarding' -f $cli)
      Write-Log ('PowerShell: & "{0}" onboarding' -f $cli)
    }
    # Keep the prerequisite on failures; successful CLI calls already handle it.
    Write-CliUsage $cli ($exitCode -ne 0)
    return $exitCode
  }

  # Waits for the installer alone: a per-user install launches the browser,
  # which must not keep this script waiting. A User Account Control prompt
  # raised from a background process can open behind other windows or only
  # flash on the taskbar. Remind the user after the first minute, then every
  # minute while any prompt is pending. It may belong
  # to another program, so the reminder names the one to answer.
  function Wait-Installer([System.Diagnostics.Process]$Process) {
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $nextReminder = 60
    while (-not $Process.WaitForExit(1000)) {
      if ($clock.Elapsed.TotalSeconds -lt $nextReminder) {
        continue
      }
      if (@(Get-Process -Name consent -ErrorAction Ignore).Count) {
        Write-Log ('Still installing. If a Windows permission prompt (User ' +
                   'Account Control) for "ego Installer" from CITRO LABS ' +
                   'PTE. LIMITED is open, choose Yes to install.')
        Write-Log ('The prompt may open behind other windows or flash on ' +
                   'the taskbar.')
        Write-Log 'Installation may take a few minutes; do not interrupt it.'
      }
      # Count from now, not from the missed due time, so that a pause, such
      # as sleep or a selection that holds up the console, does not set off
      # a burst of reminders.
      $nextReminder = $clock.Elapsed.TotalSeconds + 60
    }
  }

  # ShellExecute keeps the installer from inheriting this console's handles,
  # so its own logging stays out of the stderr that ego-browser writes to.
  function Invoke-Installer([string]$Path) {
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $Path
    $startInfo.Arguments = '--silent=allow-uac'
    $startInfo.UseShellExecute = $true
    $process = [System.Diagnostics.Process]::Start($startInfo)
    try {
      Write-Log 'Installing ego lite, please wait...'
      Wait-Installer $process
      return $process.ExitCode
    } finally {
      $process.Dispose()
    }
  }

  function Select-SetupUrl([string]$Architecture) {
    switch ($Architecture) {
      'AMD64' { return $SetupUrlX64 }
      'ARM64' { return $SetupUrlArm64 }
      default {
        Stop-Script ('unsupported Windows architecture: ' + $Architecture)
      }
    }
  }

  function Enable-Tls12 {
    $protocols = [Net.ServicePointManager]::SecurityProtocol
    # 0 is SystemDefault, which already lets Windows pick TLS 1.2 or later.
    if ([int]$protocols -ne 0 -and -not ([int]$protocols -band 3072)) {
      [Net.ServicePointManager]::SecurityProtocol =
          [Net.SecurityProtocolType]([int]$protocols -bor 3072)
    }
  }

  # WebException messages are localized on a worker thread whatever the
  # script's culture, so describe failures by status instead.
  function Get-DownloadError($ErrorRecord) {
    $exception = $ErrorRecord.Exception
    while ($exception -and -not ($exception -is [Net.WebException]) -and
           $exception.InnerException) {
      $exception = $exception.InnerException
    }
    if ($exception -is [Net.WebException]) {
      if ($exception.Response -and $exception.Response.StatusCode) {
        return ('HTTP {0} {1}' -f [int]$exception.Response.StatusCode,
                $exception.Response.StatusCode)
      }
      return ('network error {0}' -f $exception.Status)
    }
    return $ErrorRecord.Exception.Message
  }

  # Wait up to 30 seconds for a response, not for the complete file download.
  # Retry failed downloads up to three attempts.
  function Save-Installer([string]$Url, [string]$Destination) {
    Enable-Tls12
    for ($attempt = 1; $attempt -le 3; $attempt++) {
      try {
        # Without a timeout, a connection that never answers hangs forever.
        Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing `
            -TimeoutSec 30
        return
      } catch {
        $message = Get-DownloadError $_
        if ($attempt -eq 3) {
          Stop-Script ('failed to download ego lite from {0}: {1}' -f
                       $Url, $message)
        }
        Write-Log ('Download failed ({0}); retrying ...' -f $message)
        Start-Sleep -Seconds 2
      }
    }
  }

  function Assert-InstallerSignature([string]$Path) {
    # A PowerShell 7 parent that starts this script through another process,
    # such as Git Bash, leaves its own module paths in PSModulePath, and
    # Windows PowerShell then cannot load Microsoft.PowerShell.Security from
    # them. Load the in-box module by its path instead.
    if ($PSVersionTable.PSEdition -ne 'Core') {
      $module = 'Microsoft.PowerShell.Security'
      Import-Module ([IO.Path]::Combine($PSHOME, 'Modules', $module,
                                        $module + '.psd1'))
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    $subject = ''
    if ($signature.SignerCertificate) {
      $subject = $signature.SignerCertificate.Subject
    }
    if ($signature.Status -ne 'Valid' -or $subject -notmatch $SignerPattern) {
      # Limit untrusted certificate text before displaying it.
      $signer = $subject -replace '[^\x20-\x7E]', '?'
      if ($signer.Length -gt 100) {
        $signer = $signer.Substring(0, 100) + '...'
      }
      if ($signature.Status -ne 'Valid') {
        $reason = switch ([string]$signature.Status) {
          'NotSigned' { 'the downloaded file has no digital signature' }
          'HashMismatch' {
            'the file contents do not match its signature; the file may ' +
            'have been changed or damaged'
          }
          'NotTrusted' { 'Windows does not trust the signing certificate' }
          default { 'Windows could not verify the digital signature' }
        }
        Stop-Script (('installer signature verification failed: {0} ' +
                      '(status: {1}). Installation stopped. Download the ' +
                      'installer again from {2}') -f
                     $reason, $signature.Status, $DownloadPageUrl)
      }
      Stop-Script (('installer publisher mismatch. Expected organization: ' +
                    'CITRO LABS PTE. LIMITED. Actual certificate: {0}. ' +
                    'Installation stopped. Download the official installer ' +
                    'from {1}') -f $signer, $DownloadPageUrl)
    }
  }

  # The installer can hold its file for a moment after it exits. Failed
  # attempts are ignored rather than caught so that they leave no records in
  # $Error of a session that stays open.
  function Remove-TempDir([string]$Path) {
    for ($attempt = 1; $attempt -le 10; $attempt++) {
      Remove-Item -LiteralPath $Path -Recurse -Force -Confirm:$false `
          -ErrorAction Ignore
      if (-not (Test-Path -LiteralPath $Path)) {
        return
      }
      Start-Sleep -Seconds 1
    }
    Write-Log ('warning: could not remove ' + $Path)
  }

  function Install-EgoLite([bool]$Elevated) {
    if ($Elevated) {
      Write-Log ('Running as administrator, so ego lite will be installed ' +
                 'for all users. install.ps1 does not need administrator ' +
                 'rights.')
    }
    if (-not [Environment]::Is64BitOperatingSystem) {
      Stop-Script 'ego lite needs 64-bit Windows.'
    }
    $architecture = [Environment]::GetEnvironmentVariable(
        'PROCESSOR_ARCHITECTURE', 'Machine')
    $setupUrl = Select-SetupUrl $architecture
    $tempRoot = [IO.Path]::GetTempPath()
    # Clear what an interrupted earlier run left behind.
    foreach ($stale in @(Get-ChildItem -LiteralPath $tempRoot -Directory `
                             -Filter 'ego-lite-install-*' `
                             -ErrorAction Ignore)) {
      if ($stale.LastWriteTime -lt (Get-Date).AddDays(-1)) {
        Remove-Item -LiteralPath $stale.FullName -Recurse -Force `
            -Confirm:$false -ErrorAction Ignore
      }
    }
    $tempDir = Join-Path $tempRoot `
        ('ego-lite-install-' + [Guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $tempDir
    try {
      $setup = Join-Path $tempDir 'egoliteSetup.exe'
      Write-Log ('Downloading ego lite installer from {0} ...' -f $setupUrl)
      if (-not $Elevated) {
        Write-Log 'If Windows asks for permission, choose Yes to install.'
      }
      Save-Installer $setupUrl $setup
      Assert-InstallerSignature $setup
      Write-Log 'Installer downloaded and verified.'
      try {
        $exitCode = Invoke-Installer $setup
      } catch [System.ComponentModel.Win32Exception] {
        # The installer is an x64 program. Windows on Arm releases without x64
        # emulation, such as Windows 10 before build 21277, cannot start it and
        # report ERROR_BAD_EXE_FORMAT (193) or ERROR_EXE_MACHINE_TYPE_MISMATCH
        # (216).
        if ($architecture -ne 'ARM64' -or
            @(193, 216) -notcontains $_.Exception.NativeErrorCode) {
          throw
        }
        Stop-Script (('could not start the x64 installer (Windows error ' +
                      '{0}). This Windows on Arm may not be able to run x64 ' +
                      'programs; update to Windows 11.') -f
                     $_.Exception.NativeErrorCode)
      }
    } finally {
      Remove-TempDir $tempDir
    }
    if ($exitCode -eq 0) {
      return
    }
    # Pass the installer's code on, except codes whose low 8 bits are 0, such
    # as 75008: Git Bash keeps only those bits and would report success.
    $scriptExitCode = $exitCode
    if (($exitCode -band 0xFF) -eq 0) {
      $scriptExitCode = 1
    }
    if ($exitCode -eq $SetupLockedExitCode) {
      Stop-Script ('another ego lite installation is running (exit code ' +
                   '75075). Wait for it to finish, then run install.ps1 ' +
                   'again.') $scriptExitCode
    }
    if ($exitCode -eq $SetupRegistrationFailedExitCode) {
      Stop-Script ('ego lite updater registration failed (exit code 75003, ' +
                   '0x000124FB). Run install.ps1 again and choose Yes in ' +
                   'the Windows permission (UAC) prompt, or ask the user ' +
                   'to download and run the official installer from ' +
                   $DownloadPageUrl + ' outside the agent terminal.') `
          $scriptExitCode
    }
    Stop-Script (('the ego lite installer failed with exit code {0} ' +
                  '(0x{0:X8}). Check updater.log under "Citro Labs\EgoUpdater" ' +
                  'in Program Files (x86) or %LOCALAPPDATA% for details, ' +
                  'or install ego ' +
                  'lite from ' + $DownloadPageUrl) -f $exitCode) $scriptExitCode
  }

  function Invoke-Main {
    $windowsMajorVersion = Get-RegistryValue 'LocalMachine' 'Registry64' `
        'SOFTWARE\Microsoft\Windows NT\CurrentVersion' `
        'CurrentMajorVersionNumber'
    if ([int]$windowsMajorVersion -lt $MinimumWindowsMajorVersion) {
      Stop-Script 'install.ps1 requires Windows 10 or later.'
    }

    $applicationDir = Find-InstallDirectory
    $cli = $null
    if ($applicationDir) {
      $cli = Get-CliPath $applicationDir
    }

    # Earlier versions forwarded arguments to ego-browser; fail loudly rather
    # than let a caller believe its command ran.
    if ($ScriptArgs.Count -gt 0) {
      if (-not $applicationDir) {
        Stop-Script ('install.ps1 takes no arguments. ego lite is not ' +
                     'installed; run install.ps1 without arguments to ' +
                     'install it, then use ego-browser for other commands.')
      }
      $where = ''
      if ($cli) {
        $where = ' at "' + $cli + '"'
      }
      Stop-Script ('install.ps1 takes no arguments; it only installs ego ' +
                   'lite. Run ego-browser' + $where + ' directly for other ' +
                   'commands.')
    }

    if ($applicationDir) {
      Write-Log 'ego lite is already installed; no need to install it again.'
      if ($cli) {
        Write-CliUsage $cli $false
      } else {
        Write-Log ('warning: ego lite is installed in "' + $applicationDir +
                   '", but its ego-browser was not found. Reinstall ego lite ' +
                   'from ' + $DownloadPageUrl)
      }
      return 0
    }

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if ($identity.IsSystem) {
      Stop-Script 'run install.ps1 as the signed-in user, not as SYSTEM.'
    }
    $principal = New-Object Security.Principal.WindowsPrincipal $identity
    $elevated = $principal.IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
    Install-EgoLite $elevated

    $applicationDir = Find-InstallDirectory
    if (-not $applicationDir) {
      Stop-Script ('the ego lite installer exited with code 0, but ego lite ' +
                   'was not found where it installs. The installer log is ' +
                   'updater.log under "Citro Labs\EgoUpdater" in Program ' +
                   'Files (x86) or in %LOCALAPPDATA%.')
    }
    return (Start-Onboarding $applicationDir $elevated)
  }

  # Tells whether a user types commands into this session, so that exit
  # would close their window. The console host reads typed commands unless
  # its input is redirected or it ends after -Command or -File, which only
  # its own noExit flag tells reliably (_noExit in PowerShell 7). Other
  # hosts, such as the ISE, are treated as typed into.
  function Test-TypedSession {
    if ($Host.Name -ne 'ConsoleHost') {
      return $true
    }
    # Input from a pipe or a file comes from a program, which wants the code.
    if ([Console]::IsInputRedirected) {
      return $false
    }
    try {
      $flags = [Reflection.BindingFlags]'Instance, NonPublic'
      $console = $Host.GetType().GetProperty('ExternalHost', $flags).GetValue(
          $Host, $null)
      foreach ($name in @('noExit', '_noExit')) {
        $field = $console.GetType().GetField($name, $flags)
        if ($field) {
          return [bool]$field.GetValue($console)
        }
      }
    } catch {
    }
    # Without the flag, keep exit codes reliable rather than windows open.
    return $false
  }

  $exitCode = 0
  $callerUICulture = [Threading.Thread]::CurrentThread.CurrentUICulture
  try {
    # Temporarily use English messages on this PowerShell thread only;
    # this does not change Windows settings. Restore the language in finally.
    [Threading.Thread]::CurrentThread.CurrentUICulture =
        [Globalization.CultureInfo]::GetCultureInfo('en-US')
    # The cast fails loudly should anything in Invoke-Main write output
    # besides its exit code.
    $exitCode = [int](Invoke-Main)
  } catch {
    if ($_.Exception.Data.Contains($ExitCodeKey)) {
      $exitCode = $_.Exception.Data[$ExitCodeKey]
    } else {
      Write-Log ('error: {0} (install.ps1 line {1})' -f
                 $_.Exception.Message, $_.InvocationInfo.ScriptLineNumber)
      $exitCode = 1
    }
  } finally {
    [Threading.Thread]::CurrentThread.CurrentUICulture = $callerUICulture
  }

  # exit ends only this script when it runs from a file. Through
  # Invoke-Expression it ends the whole session, which passes the code on to
  # a program but would close a window that the user typed the command into.
  # $MyInvocation.ScriptName is the file that called this block, if any.
  if ($MyInvocation.ScriptName -or -not (Test-TypedSession)) {
    exit $exitCode
  }
  $global:LASTEXITCODE = $exitCode
} @args

# SIG # Begin signature block
# MIIoqQYJKoZIhvcNAQcCoIIomjCCKJYCAQExDzANBglghkgBZQMEAgEFADB5Bgor
# BgEEAYI3AgEEoGswaTA0BgorBgEEAYI3AgEeMCYCAwEAAAQQH8w7YFlLCE63JNLG
# KX7zUQIBAAIBAAIBAAIBAAIBADAxMA0GCWCGSAFlAwQCAQUABCDbs9kjcIwvivcZ
# H9T2E6/u56ctOy2lDParK7/XBmlc+qCCDd4wggawMIIEmKADAgECAhAIrUCyYNKc
# TJ9ezam9k67ZMA0GCSqGSIb3DQEBDAUAMGIxCzAJBgNVBAYTAlVTMRUwEwYDVQQK
# EwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5jb20xITAfBgNV
# BAMTGERpZ2lDZXJ0IFRydXN0ZWQgUm9vdCBHNDAeFw0yMTA0MjkwMDAwMDBaFw0z
# NjA0MjgyMzU5NTlaMGkxCzAJBgNVBAYTAlVTMRcwFQYDVQQKEw5EaWdpQ2VydCwg
# SW5jLjFBMD8GA1UEAxM4RGlnaUNlcnQgVHJ1c3RlZCBHNCBDb2RlIFNpZ25pbmcg
# UlNBNDA5NiBTSEEzODQgMjAyMSBDQTEwggIiMA0GCSqGSIb3DQEBAQUAA4ICDwAw
# ggIKAoICAQDVtC9C0CiteLdd1TlZG7GIQvUzjOs9gZdwxbvEhSYwn6SOaNhc9es0
# JAfhS0/TeEP0F9ce2vnS1WcaUk8OoVf8iJnBkcyBAz5NcCRks43iCH00fUyAVxJr
# Q5qZ8sU7H/Lvy0daE6ZMswEgJfMQ04uy+wjwiuCdCcBlp/qYgEk1hz1RGeiQIXhF
# LqGfLOEYwhrMxe6TSXBCMo/7xuoc82VokaJNTIIRSFJo3hC9FFdd6BgTZcV/sk+F
# LEikVoQ11vkunKoAFdE3/hoGlMJ8yOobMubKwvSnowMOdKWvObarYBLj6Na59zHh
# 3K3kGKDYwSNHR7OhD26jq22YBoMbt2pnLdK9RBqSEIGPsDsJ18ebMlrC/2pgVItJ
# wZPt4bRc4G/rJvmM1bL5OBDm6s6R9b7T+2+TYTRcvJNFKIM2KmYoX7BzzosmJQay
# g9Rc9hUZTO1i4F4z8ujo7AqnsAMrkbI2eb73rQgedaZlzLvjSFDzd5Ea/ttQokbI
# YViY9XwCFjyDKK05huzUtw1T0PhH5nUwjewwk3YUpltLXXRhTT8SkXbev1jLchAp
# QfDVxW0mdmgRQRNYmtwmKwH0iU1Z23jPgUo+QEdfyYFQc4UQIyFZYIpkVMHMIRro
# OBl8ZhzNeDhFMJlP/2NPTLuqDQhTQXxYPUez+rbsjDIJAsxsPAxWEQIDAQABo4IB
# WTCCAVUwEgYDVR0TAQH/BAgwBgEB/wIBADAdBgNVHQ4EFgQUaDfg67Y7+F8Rhvv+
# YXsIiGX0TkIwHwYDVR0jBBgwFoAU7NfjgtJxXWRM3y5nP+e6mK4cD08wDgYDVR0P
# AQH/BAQDAgGGMBMGA1UdJQQMMAoGCCsGAQUFBwMDMHcGCCsGAQUFBwEBBGswaTAk
# BggrBgEFBQcwAYYYaHR0cDovL29jc3AuZGlnaWNlcnQuY29tMEEGCCsGAQUFBzAC
# hjVodHRwOi8vY2FjZXJ0cy5kaWdpY2VydC5jb20vRGlnaUNlcnRUcnVzdGVkUm9v
# dEc0LmNydDBDBgNVHR8EPDA6MDigNqA0hjJodHRwOi8vY3JsMy5kaWdpY2VydC5j
# b20vRGlnaUNlcnRUcnVzdGVkUm9vdEc0LmNybDAcBgNVHSAEFTATMAcGBWeBDAED
# MAgGBmeBDAEEATANBgkqhkiG9w0BAQwFAAOCAgEAOiNEPY0Idu6PvDqZ01bgAhql
# +Eg08yy25nRm95RysQDKr2wwJxMSnpBEn0v9nqN8JtU3vDpdSG2V1T9J9Ce7FoFF
# UP2cvbaF4HZ+N3HLIvdaqpDP9ZNq4+sg0dVQeYiaiorBtr2hSBh+3NiAGhEZGM1h
# mYFW9snjdufE5BtfQ/g+lP92OT2e1JnPSt0o618moZVYSNUa/tcnP/2Q0XaG3Ryw
# YFzzDaju4ImhvTnhOE7abrs2nfvlIVNaw8rpavGiPttDuDPITzgUkpn13c5Ubdld
# AhQfQDN8A+KVssIhdXNSy0bYxDQcoqVLjc1vdjcshT8azibpGL6QB7BDf5WIIIJw
# 8MzK7/0pNVwfiThV9zeKiwmhywvpMRr/LhlcOXHhvpynCgbWJme3kuZOX956rEnP
# LqR0kq3bPKSchh/jwVYbKyP/j7XqiHtwa+aguv06P0WmxOgWkVKLQcBIhEuWTatE
# QOON8BUozu3xGFYHKi8QxAwIZDwzj64ojDzLj4gLDb879M4ee47vtevLt/B3E+bn
# KD+sEq6lLyJsQfmCXBVmzGwOysWGw/YmMwwHS6DTBwJqakAwSEs0qFEgu60bhQji
# WQ1tygVQK+pKHJ6l/aCnHwZ05/LWUpD9r4VIIflXO7ScA+2GRfS0YW6/aOImYIbq
# yK+p/pQd52MbOoZWeE4wggcmMIIFDqADAgECAhALigxA3WFldMDjpNkEtg0fMA0G
# CSqGSIb3DQEBCwUAMGkxCzAJBgNVBAYTAlVTMRcwFQYDVQQKEw5EaWdpQ2VydCwg
# SW5jLjFBMD8GA1UEAxM4RGlnaUNlcnQgVHJ1c3RlZCBHNCBDb2RlIFNpZ25pbmcg
# UlNBNDA5NiBTSEEzODQgMjAyMSBDQTEwHhcNMjYxMDE5MDAwMDAwWhcNMjcxMDE4
# MjM1OTU5WjCBrjETMBEGCysGAQQBgjc8AgEDEwJTRzEdMBsGA1UEDwwUUHJpdmF0
# ZSBPcmdhbml6YXRpb24xEzARBgNVBAUTCjIwMjU0Mzg5M00xCzAJBgNVBAYTAlNH
# MRIwEAYDVQQHEwlTSU5HQVBPUkUxIDAeBgNVBAoTF0NJVFJPIExBQlMgUFRFLiBM
# SU1JVEVEMSAwHgYDVQQDExdDSVRSTyBMQUJTIFBURS4gTElNSVRFRDCCAaIwDQYJ
# KoZIhvcNAQEBBQADggGPADCCAYoCggGBANdlh49OYgt43NikALF34Qo8APAnHFNg
# MfPOOaoZhBJAlaH5w4hdBSzXsX580szni7cLy/YpXh8kELhX3WEVqMw8Xej1iUf9
# hp7AzIE2VQoaeDQSbCxcBq3lgWjS8Ema3qdt8yiLh0J+NsRIrMchENYu7oKRrYbZ
# 3n565hU6JYiAc1XeZSrjAldJZY3KcdtBMXgpPZovlb5VUCXAd2+vHqSqeSH2ZKQS
# 5h6PIRhkIgbyeJ1pX0O5CUVKVkrIEXIDfdf7RV+UiCwLi8s5ZS/gsZWgC3qPlwDt
# wLia+ZW3AKU3rjAE6MLirFS4pJFhcBl7sluZYW9w8gflmu2FdErIIiuuwmQf8avw
# fCorbk00qYd06Ky20vMFJMbMCQ2mZF81FTXxyYmEP+qpn6+eLIOscn0DEGYXct/5
# F7m+0iFc3ECB0wUXLGIopsySYHgrt2l+N4ZqJ6/8/5Mkmfm4RNDg8vw+lzNEj6Xk
# ABj83aGf9WJ/kq56IVsiF6bH9IUPByayFQIDAQABo4ICAjCCAf4wHwYDVR0jBBgw
# FoAUaDfg67Y7+F8Rhvv+YXsIiGX0TkIwHQYDVR0OBBYEFKv2/IdaVRouM3jXAWtV
# XAUyGsHVMD0GA1UdIAQ2MDQwMgYFZ4EMAQMwKTAnBggrBgEFBQcCARYbaHR0cDov
# L3d3dy5kaWdpY2VydC5jb20vQ1BTMA4GA1UdDwEB/wQEAwIHgDATBgNVHSUEDDAK
# BggrBgEFBQcDAzCBtQYDVR0fBIGtMIGqMFOgUaBPhk1odHRwOi8vY3JsMy5kaWdp
# Y2VydC5jb20vRGlnaUNlcnRUcnVzdGVkRzRDb2RlU2lnbmluZ1JTQTQwOTZTSEEz
# ODQyMDIxQ0ExLmNybDBToFGgT4ZNaHR0cDovL2NybDQuZGlnaWNlcnQuY29tL0Rp
# Z2lDZXJ0VHJ1c3RlZEc0Q29kZVNpZ25pbmdSU0E0MDk2U0hBMzg0MjAyMUNBMS5j
# cmwwgZQGCCsGAQUFBwEBBIGHMIGEMCQGCCsGAQUFBzABhhhodHRwOi8vb2NzcC5k
# aWdpY2VydC5jb20wXAYIKwYBBQUHMAKGUGh0dHA6Ly9jYWNlcnRzLmRpZ2ljZXJ0
# LmNvbS9EaWdpQ2VydFRydXN0ZWRHNENvZGVTaWduaW5nUlNBNDA5NlNIQTM4NDIw
# MjFDQTEuY3J0MAkGA1UdEwQCMAAwDQYJKoZIhvcNAQELBQADggIBABKTkAa8Snvl
# sitt2bykxmm9waqm+Bsze1aOlnK46XxT+qT1Lf1sAdUTYNdwTJ1t5NWwxgJYTEKT
# rI/SxzCyisIdKStbRP6KcIPm3F66MzHQQlbg1g0xlkSEzF5h+7cgB+jYXaVbB4FC
# co93zMOKqQ5eCQv7egjRiUyIB3qRxD87RtdHK4ZG61injb2yo62fDwJs/Ku2DuzZ
# 7qs5fOYu+FOl9kkVVyiHVI8P92L4mLGvLgOkdn44xg0ukQ0p9EXv7engrCcS+QaK
# z/f2JzCbLj7wNitj7tNLHXf5r8BQd3tuYcdi3l9JRYlpgPsmQ6wNbZ29Lpfcaju/
# oHrkwo/lYQVXQouEZawhSZ56N6/p9NxYKkWS7yGtvs2CLXTBKXUEx9Pb9ZL12coE
# 2uChR3N4hA5c9PbTeY7I8fQrN+lHKHnOEU12qgXVqevBveR4cgSeoQvt1KH9xKNU
# 1d+wH5Dlf7HdAopJXxV2L2XIVXO/QLIHRRMXbRHu7DgJxAEgpWy+NIT69yNY1On/
# nz3iv/DVIv6mPU5aZSpijttcvGB7aebMgGaZekRKIBPQ2zgRF4K3OOpDCDg4D1L2
# 9miivpMAG18iXfZfL/GFMXkGCDAEOHLtZGCArEagO16LfoxdS+tL/RcaEja6xJ2b
# ceYdG+ITbQDbsYfc+bqCXJWQm668HvuVMYIaITCCGh0CAQEwfTBpMQswCQYDVQQG
# EwJVUzEXMBUGA1UEChMORGlnaUNlcnQsIEluYy4xQTA/BgNVBAMTOERpZ2lDZXJ0
# IFRydXN0ZWQgRzQgQ29kZSBTaWduaW5nIFJTQTQwOTYgU0hBMzg0IDIwMjEgQ0Ex
# AhALigxA3WFldMDjpNkEtg0fMA0GCWCGSAFlAwQCAQUAoHwwEAYKKwYBBAGCNwIB
# DDECMAAwGQYJKoZIhvcNAQkDMQwGCisGAQQBgjcCAQQwHAYKKwYBBAGCNwIBCzEO
# MAwGCisGAQQBgjcCARUwLwYJKoZIhvcNAQkEMSIEIH7A+y45BRhTcn8RfrByoaFW
# BTKKmRcu0cMSqGCFRqkKMA0GCSqGSIb3DQEBAQUABIIBgKARMT4MJ3WrYXdnpflT
# w1WH3t0o8bsrQ3BuOqS91RoGyTBy/iPr5PL/n9MZLHQ9SYbIr7wGbhXDcoUSbaGb
# msrEG8y9AtCWrosQNkP1ktoTPm7FOc81YRAv3Xrwx1/m/W8NtTCpBEqF1OZQdUa3
# /Nryn/3sfLNZgP0lWIADJBn7rQpzKgsNYumXQzgZZ3iNFxefBRcmYT840VrSZ0Tx
# EPdpScYmJxhpCNGWyVS7u3FqCi0QwR/5dnGrwPnlOZtY4GfwxzsymO/UtxCGDV1t
# hrLvYaAMfsFOCQxZs+rWvoDv1vyO5VoKDbNFw2giJHZsfdNW9VEx7qLNwugOZI3p
# 7Miw6QHT4+8zsFUifdDOWxu82PD9Q3CNdcEM/spXpP3JrhzH2DvdCMMsdkIKZmWh
# ev9tF3EnnQ2HgH0LMq86lYKeWwGxMcCaFp+GAj1lnQgQEIFoC2bcbc2rPqDGQUJ2
# xf2Bf4/PGNjfwilz5LQLuUmart7DQyAbRZJpy8dKDdKJpaGCF3cwghdzBgorBgEE
# AYI3AwMBMYIXYzCCF18GCSqGSIb3DQEHAqCCF1AwghdMAgEDMQ8wDQYJYIZIAWUD
# BAIBBQAweAYLKoZIhvcNAQkQAQSgaQRnMGUCAQEGCWCGSAGG/WwHATAxMA0GCWCG
# SAFlAwQCAQUABCCx7ASYWnIH2vRbCguICfaLDxgwVvNw4vwcwTYnWE8LhQIRAM8U
# DgOIHaXwkv7u23jEjrEYDzIwMjYxMjI0MTA0NTIzWqCCEzowggbtMIIE1aADAgEC
# AhAIT9wzT35FTtvDD4/5khg1MA0GCSqGSIb3DQEBCwUAMGkxCzAJBgNVBAYTAlVT
# MRcwFQYDVQQKEw5EaWdpQ2VydCwgSW5jLjFBMD8GA1UEAxM4RGlnaUNlcnQgVHJ1
# c3RlZCBHNCBUaW1lU3RhbXBpbmcgUlNBNDA5NiBTSEEyNTYgMjAyNSBDQTEwHhcN
# MjYwODA1MDAwMDAwWhcNMzcxMTA0MjM1OTU5WjBjMQswCQYDVQQGEwJVUzEXMBUG
# A1UEChMORGlnaUNlcnQsIEluYy4xOzA5BgNVBAMTMkRpZ2lDZXJ0IFNIQTI1NiBS
# U0E0MDk2IFRpbWVzdGFtcCBSZXNwb25kZXIgMjAyNiAxMIICIjANBgkqhkiG9w0B
# AQEFAAOCAg8AMIICCgKCAgEAtnum8sn+zUr41JtMZbP9OMYw+HwJDpG5xkIu/lqc
# fNYmMX81YmsUiHLbh9ykpeWBGKTLhYBrAN9Tdg/QEzG32XcObmgIblnr0CoQ3WSA
# eDZ6nH6X6VkFyYkJw3QBJREwvm4UhLzSxmwPA7cFKRTEOMsmEEj6qJk/dqLEAL+o
# QYuOwE2UuiX1Vnul8YReIyWd4kgLn9gq6LNXM0UplkR6jL/QHxmb6fMoGBJYbnaU
# I7XD6cKDpekK2SVMld4iDbzeHDtOaaxldH5IxuNusQ69nd8/ZXEiB5Hbxj3RlK13
# cX1W4DlFXKdv/CEhM8Cj1vvlmvhNroyPdRGbbpBlgyf8Wdu5N6ByhFwURn0U6ozl
# PoxN22v+fviUhP+6DR547OZnpBMWDfei1f5sVGwiiW/KQTWOK97g+4RJpPzPNV4V
# YMAwO2jM2Aty2QYPVmOQTJm0msuXnJrSbl2gf9JylpkJlWXqk1Q4LJsxz+TELoQC
# ZIljbgvTJgoPU2R12ydv8i1UqL/adelA0y7U9Pmmtbze9Xx3rtajC5SzQd1jgfwA
# wsa90v9YcSPdmeoyoBBA/27cCL237l5DTYYPDLQ4ON3OLTGWnvRb6jDrf/T75gMR
# fUzSLCBQfBusm9+mSWRlC/Df6S/e9Q8i13CuhzOT2Jx+V/nlbXM4QoBwlUAhelww
# JT0CAwEAAaOCAZUwggGRMAwGA1UdEwEB/wQCMAAwHQYDVR0OBBYEFBTJY4owLtRK
# +26U8+bjQH717M3iMB8GA1UdIwQYMBaAFO9vU0rp5AZ8esrikFb2L9RJ7MtOMA4G
# A1UdDwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDCBlQYIKwYBBQUH
# AQEEgYgwgYUwJAYIKwYBBQUHMAGGGGh0dHA6Ly9vY3NwLmRpZ2ljZXJ0LmNvbTBd
# BggrBgEFBQcwAoZRaHR0cDovL2NhY2VydHMuZGlnaWNlcnQuY29tL0RpZ2lDZXJ0
# VHJ1c3RlZEc0VGltZVN0YW1waW5nUlNBNDA5NlNIQTI1NjIwMjVDQTEuY3J0MF8G
# A1UdHwRYMFYwVKBSoFCGTmh0dHA6Ly9jcmwzLmRpZ2ljZXJ0LmNvbS9EaWdpQ2Vy
# dFRydXN0ZWRHNFRpbWVTdGFtcGluZ1JTQTQwOTZTSEEyNTYyMDI1Q0ExLmNybDAg
# BgNVHSAEGTAXMAgGBmeBDAEEAjALBglghkgBhv1sBwEwDQYJKoZIhvcNAQELBQAD
# ggIBAI3FOmEenVIK35msCYB+fShAsWvSYvLBItoNdAgQ2jIqrGsVsluXMJU/+mRe
# bBc52s6lbKAvOVPXaizmKkMLLflEEKDZQx4CkS2t8aHPjkXha3hYZ010htFa3dhN
# gmalH5vuWvh3tTCf4frTS7gPtGc4Z/xaPhQ2AB1mR8eEe/WbH0RWHvVIl6VwQ3+g
# 5FKNfN2N/DWJkf13w2H+2GfqEfbd35Ww8CvoYBjLNIDTadcPWdgsjsiOaK/7EsKJ
# gLjUNIVgvcaFOLLQ/GlrA+0ZHJoFUbOr5SJN8zykPspXIXlpDJY/gqFUZRROeab9
# GVgmhbdOJcD/63RhxPahFUGbckRONqMe6DYAv6/mOG0pWd3cPStsdcS7buj5Dyni
# wRY8yooMH6ptx5vpP/pZzBPBeZD2U4IsthyxB5Jaa8qrOkB5z160TXiM5ADMspZ0
# TfD9MJoq0tFpFPssKRFhWeEDYPvcUuN7U7lvcdHl4ezQ3NT/7Ffs1sR1yh/LRbdZ
# 3B3Vc6q2WmD8mDC0p9kzl2o73iVtS946IkEj7FkRsZGww1teYxERROC745xrtjvc
# w9ZyyUjHZWGRIpJeMNsPquCDf0fkyHtB+J4AiNZqCQk23rxh+KbpyMTNVKItJ5l9
# 2Svl20U9NbqMBOVYl1h54NEYLJq1/xHWFKPNK903zJZA9P2DMIIGtDCCBJygAwIB
# AgIQDcesVwX/IZkuQEMiDDpJhjANBgkqhkiG9w0BAQsFADBiMQswCQYDVQQGEwJV
# UzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3d3cuZGlnaWNlcnQu
# Y29tMSEwHwYDVQQDExhEaWdpQ2VydCBUcnVzdGVkIFJvb3QgRzQwHhcNMjUwNTA3
# MDAwMDAwWhcNMzgwMTE0MjM1OTU5WjBpMQswCQYDVQQGEwJVUzEXMBUGA1UEChMO
# RGlnaUNlcnQsIEluYy4xQTA/BgNVBAMTOERpZ2lDZXJ0IFRydXN0ZWQgRzQgVGlt
# ZVN0YW1waW5nIFJTQTQwOTYgU0hBMjU2IDIwMjUgQ0ExMIICIjANBgkqhkiG9w0B
# AQEFAAOCAg8AMIICCgKCAgEAtHgx0wqYQXK+PEbAHKx126NGaHS0URedTa2NDZS1
# mZaDLFTtQ2oRjzUXMmxCqvkbsDpz4aH+qbxeLho8I6jY3xL1IusLopuW2qftJYJa
# DNs1+JH7Z+QdSKWM06qchUP+AbdJgMQB3h2DZ0Mal5kYp77jYMVQXSZH++0trj6A
# o+xh/AS7sQRuQL37QXbDhAktVJMQbzIBHYJBYgzWIjk8eDrYhXDEpKk7RdoX0M98
# 0EpLtlrNyHw0Xm+nt5pnYJU3Gmq6bNMI1I7Gb5IBZK4ivbVCiZv7PNBYqHEpNVWC
# 2ZQ8BbfnFRQVESYOszFI2Wv82wnJRfN20VRS3hpLgIR4hjzL0hpoYGk81coWJ+Kd
# PvMvaB0WkE/2qHxJ0ucS638ZxqU14lDnki7CcoKCz6eum5A19WZQHkqUJfdkDjHk
# ccpL6uoG8pbF0LJAQQZxst7VvwDDjAmSFTUms+wV/FbWBqi7fTJnjq3hj0XbQcd8
# hjj/q8d6ylgxCZSKi17yVp2NL+cnT6Toy+rN+nM8M7LnLqCrO2JP3oW//1sfuZDK
# iDEb1AQ8es9Xr/u6bDTnYCTKIsDq1BtmXUqEG1NqzJKS4kOmxkYp2WyODi7vQTCB
# ZtVFJfVZ3j7OgWmnhFr4yUozZtqgPrHRVHhGNKlYzyjlroPxul+bgIspzOwbtmsg
# Y1MCAwEAAaOCAV0wggFZMBIGA1UdEwEB/wQIMAYBAf8CAQAwHQYDVR0OBBYEFO9v
# U0rp5AZ8esrikFb2L9RJ7MtOMB8GA1UdIwQYMBaAFOzX44LScV1kTN8uZz/nupiu
# HA9PMA4GA1UdDwEB/wQEAwIBhjATBgNVHSUEDDAKBggrBgEFBQcDCDB3BggrBgEF
# BQcBAQRrMGkwJAYIKwYBBQUHMAGGGGh0dHA6Ly9vY3NwLmRpZ2ljZXJ0LmNvbTBB
# BggrBgEFBQcwAoY1aHR0cDovL2NhY2VydHMuZGlnaWNlcnQuY29tL0RpZ2lDZXJ0
# VHJ1c3RlZFJvb3RHNC5jcnQwQwYDVR0fBDwwOjA4oDagNIYyaHR0cDovL2NybDMu
# ZGlnaWNlcnQuY29tL0RpZ2lDZXJ0VHJ1c3RlZFJvb3RHNC5jcmwwIAYDVR0gBBkw
# FzAIBgZngQwBBAIwCwYJYIZIAYb9bAcBMA0GCSqGSIb3DQEBCwUAA4ICAQAXzvsW
# gBz+Bz0RdnEwvb4LyLU0pn/N0IfFiBowf0/Dm1wGc/Do7oVMY2mhXZXjDNJQa8j0
# 0DNqhCT3t+s8G0iP5kvN2n7Jd2E4/iEIUBO41P5F448rSYJ59Ib61eoalhnd6ywF
# LerycvZTAz40y8S4F3/a+Z1jEMK/DMm/axFSgoR8n6c3nuZB9BfBwAQYK9FHaoq2
# e26MHvVY9gCDA/JYsq7pGdogP8HRtrYfctSLANEBfHU16r3J05qX3kId+ZOczgj5
# kjatVB+NdADVZKON/gnZruMvNYY2o1f4MXRJDMdTSlOLh0HCn2cQLwQCqjFbqrXu
# vTPSegOOzr4EWj7PtspIHBldNE2K9i697cvaiIo2p61Ed2p8xMJb82Yosn0z4y25
# xUbI7GIN/TpVfHIqQ6Ku/qjTY6hc3hsXMrS+U0yy+GWqAXam4ToWd2UQ1KYT70kZ
# jE4YtL8Pbzg0c1ugMZyZZd/BdHLiRu7hAWE6bTEm4XYRkA6Tl4KSFLFk43esaUeq
# GkH/wyW4N7OigizwJWeukcyIPbAvjSabnf7+Pu0VrFgoiovRDiyx3zEdmcif/sYQ
# sfch28bZeUz2rtY/9TCA6TD8dC3JE3rYkrhLULy7Dc90G6e8BlqmyIjlgp2+VqsS
# 9/wQD7yFylIz0scmbKvFoW2jNrbM1pD2T7m3XDCCBY0wggR1oAMCAQICEA6bGI75
# 0C3n79tQ4ghAGFowDQYJKoZIhvcNAQEMBQAwZTELMAkGA1UEBhMCVVMxFTATBgNV
# BAoTDERpZ2lDZXJ0IEluYzEZMBcGA1UECxMQd3d3LmRpZ2ljZXJ0LmNvbTEkMCIG
# A1UEAxMbRGlnaUNlcnQgQXNzdXJlZCBJRCBSb290IENBMB4XDTIyMDgwMTAwMDAw
# MFoXDTMxMTEwOTIzNTk1OVowYjELMAkGA1UEBhMCVVMxFTATBgNVBAoTDERpZ2lD
# ZXJ0IEluYzEZMBcGA1UECxMQd3d3LmRpZ2ljZXJ0LmNvbTEhMB8GA1UEAxMYRGln
# aUNlcnQgVHJ1c3RlZCBSb290IEc0MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIIC
# CgKCAgEAv+aQc2jeu+RdSjwwIjBpM+zCpyUuySE98orYWcLhKac9WKt2ms2uexuE
# DcQwH/MbpDgW61bGl20dq7J58soR0uRf1gU8Ug9SH8aeFaV+vp+pVxZZVXKvaJNw
# wrK6dZlqczKU0RBEEC7fgvMHhOZ0O21x4i0MG+4g1ckgHWMpLc7sXk7Ik/ghYZs0
# 6wXGXuxbGrzryc/NrDRAX7F6Zu53yEioZldXn1RYjgwrt0+nMNlW7sp7XeOtyU9e
# 5TXnMcvak17cjo+A2raRmECQecN4x7axxLVqGDgDEI3Y1DekLgV9iPWCPhCRcKtV
# gkEy19sEcypukQF8IUzUvK4bA3VdeGbZOjFEmjNAvwjXWkmkwuapoGfdpCe8oU85
# tRFYF/ckXEaPZPfBaYh2mHY9WV1CdoeJl2l6SPDgohIbZpp0yt5LHucOY67m1O+S
# kjqePdwA5EUlibaaRBkrfsCUtNJhbesz2cXfSwQAzH0clcOP9yGyshG3u3/y1Yxw
# LEFgqrFjGESVGnZifvaAsPvoZKYz0YkH4b235kOkGLimdwHhD5QMIR2yVCkliWzl
# DlJRR3S+Jqy2QXXeeqxfjT/JvNNBERJb5RBQ6zHFynIWIgnffEx1P2PsIV/EIFFr
# b7GrhotPwtZFX50g/KEexcCPorF+CiaZ9eRpL5gdLfXZqbId5RsCAwEAAaOCATow
# ggE2MA8GA1UdEwEB/wQFMAMBAf8wHQYDVR0OBBYEFOzX44LScV1kTN8uZz/nupiu
# HA9PMB8GA1UdIwQYMBaAFEXroq/0ksuCMS1Ri6enIZ3zbcgPMA4GA1UdDwEB/wQE
# AwIBhjB5BggrBgEFBQcBAQRtMGswJAYIKwYBBQUHMAGGGGh0dHA6Ly9vY3NwLmRp
# Z2ljZXJ0LmNvbTBDBggrBgEFBQcwAoY3aHR0cDovL2NhY2VydHMuZGlnaWNlcnQu
# Y29tL0RpZ2lDZXJ0QXNzdXJlZElEUm9vdENBLmNydDBFBgNVHR8EPjA8MDqgOKA2
# hjRodHRwOi8vY3JsMy5kaWdpY2VydC5jb20vRGlnaUNlcnRBc3N1cmVkSURSb290
# Q0EuY3JsMBEGA1UdIAQKMAgwBgYEVR0gADANBgkqhkiG9w0BAQwFAAOCAQEAcKC/
# Q1xV5zhfoKN0Gz22Ftf3v1cHvZqsoYcs7IVeqRq7IviHGmlUIu2kiHdtvRoU9BNK
# ei8ttzjv9P+Aufih9/Jy3iS8UgPITtAq3votVs/59PesMHqai7Je1M/RQ0SbQyHr
# lnKhSLSZy51PpwYDE3cnRNTnf+hZqPC/Lwum6fI0POz3A8eHqNJMQBk1RmppVLC4
# oVaO7KTVPeix3P0c2PR3WlxUjG/voVA9/HYJaISfb8rbII01YBwCA8sgsKxYoA5A
# Y8WYIsGyWfVVa88nq2x2zm8jLfR+cWojayL/ErhULSd+2DrZ8LaHlv1b0VysGMNN
# n3O3AamfV6peKOK5lDGCA3wwggN4AgEBMH0waTELMAkGA1UEBhMCVVMxFzAVBgNV
# BAoTDkRpZ2lDZXJ0LCBJbmMuMUEwPwYDVQQDEzhEaWdpQ2VydCBUcnVzdGVkIEc0
# IFRpbWVTdGFtcGluZyBSU0E0MDk2IFNIQTI1NiAyMDI1IENBMQIQCE/cM09+RU7b
# ww+P+ZIYNTANBglghkgBZQMEAgEFAKCB0TAaBgkqhkiG9w0BCQMxDQYLKoZIhvcN
# AQkQAQQwHAYJKoZIhvcNAQkFMQ8XDTI2MTIyNDEwNDUyM1owKwYLKoZIhvcNAQkQ
# AgwxHDAaMBgwFgQUUdmr2gNJc9hPQmaspIJI5rNpxDkwLwYJKoZIhvcNAQkEMSIE
# IOG88zl1WfSuVpdH3w3rsxOx3YSgI6YQG3F1szMmg11VMDcGCyqGSIb3DQEJEAIv
# MSgwJjAkMCIEIC2gnaf0Ex+f5y22xebpyWVnVa8EPx6nQswNISDhQev8MA0GCSqG
# SIb3DQEBAQUABIICAFp/Z/PmbNEuLIm6d0jpnNqxgjW+QIitMAQf9G2Xs1/UhP5N
# mKF/MmC2mG6zieQnGL15/cD5fb9RwZlNZwTWWeAjkxtdKFg6bWoRk+52JCEgb0kk
# c+xwcNaX0w41wM4Qp9Xa2ahQymrQ2SBbHA5LBhn/og+vGPlwB3FkSIwuQdlsRAdl
# oCvEycEZ4lTAGG/iNLQYx14JePO81mqRGBFW4guqMKRgOWXWeDqSmsAggOwqymYX
# vYYARosbrNC8bWgP17aj9cz0bvMiP3Hf4uTe9Ijw3PVBC99vAyEp4ytHwGoHpyZh
# nAe2OTUseqkTggZwMOBVuGksg61icPeT7WXypj2B4lzhHISAU4gWBo4ip1Lrgw2m
# tC2LQAGpMjVyTUJr/SklrgCdn9eVbzO5Qpwf+8EsHbibzryiqzaMYeBlQ+bllWFh
# VsFQ4hzBHM6eRn5wKGmQVYpKN9nNPVUrDipLla8QR5Jt69d0d9v6fOJ+RR072RFT
# cMHrS64H3jMrXaKwplszMuMYghtPDqn8SMjFBfqCH9u8Dmifa9Y3ngR74RdO24lK
# kj+KTe8ClHP2IEiPgI874aQLjE9xH2Zuq/mS1PLrBpuwTtNv1/xIi05wAiXnUiG0
# am5OAnO6HIrKP/8nExCvxZXbGPxju7lno6tMLwe1I7dZhK8y0oxkGXKclnB8
# SIG # End signature block
