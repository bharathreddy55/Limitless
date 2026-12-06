param(
    [ValidateRange(1, 2100000000)]
    [int]$VersionCode = 1,
    [switch]$Offline
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$androidProject = Join-Path $root 'android'
$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
$signer = Join-Path $sdk 'build-tools/36.0.0/apksigner.bat'
if (-not (Test-Path -LiteralPath $signer -PathType Leaf)) {
    throw 'Install Android SDK Build-Tools 36.0.0 and set ANDROID_HOME to the SDK directory.'
}
$env:ANDROID_HOME = $sdk
$keytool = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/keytool.exe' } else { 'keytool.exe' }

$stateRoot = (New-Item -ItemType Directory -Path (Join-Path $env:LOCALAPPDATA 'Limitless') -Force).FullName
$signingPath = Join-Path $stateRoot 'AndroidBetaSigning'
$lockPath = Join-Path $stateRoot 'android-beta-build.lock'
$lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
$staging = $null
$pendingApk = $null
try {
    Push-Location -LiteralPath $root
    try {
        npm run android:sync
        if ($LASTEXITCODE -ne 0) { throw 'Android web asset sync failed.' }
    } finally {
        Pop-Location
    }

    Push-Location -LiteralPath $androidProject
    try {
        $gradleArgs = @(':app:assemblePrivateRelease', "-PlimitlessBetaVersionCode=$VersionCode", '--console=plain')
        if ($Offline) { $gradleArgs += '--offline' }
        .\gradlew.bat @gradleArgs
        if ($LASTEXITCODE -ne 0) { throw 'Android beta build failed.' }
    } finally {
        Pop-Location
    }

    $keyName = 'limitless-beta'
    $keyFile = 'limitless-beta.p12'
    $passwordFile = 'password.dpapi'
    if (-not (Test-Path -LiteralPath $signingPath)) {
        $staging = (New-Item -ItemType Directory -Path (Join-Path $stateRoot ([Guid]::NewGuid().ToString('N')))).FullName
        $env:LIMITLESS_ANDROID_BETA_SIGNING_PASSWORD = [Convert]::ToBase64String(
            [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
        )
        & $keytool -genkeypair -keystore (Join-Path $staging $keyFile) -storetype PKCS12 -alias $keyName `
            -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Limitless Private Beta' `
            -storepass:env LIMITLESS_ANDROID_BETA_SIGNING_PASSWORD
        if ($LASTEXITCODE -ne 0) { throw 'Android beta key generation failed.' }
        $protectedPassword = ConvertTo-SecureString $env:LIMITLESS_ANDROID_BETA_SIGNING_PASSWORD -AsPlainText -Force
        ConvertFrom-SecureString $protectedPassword | Set-Content -LiteralPath (Join-Path $staging $passwordFile) -Encoding ascii
        [IO.Directory]::Move($staging, $signingPath)
        $staging = $null
    }

    $keystore = Join-Path $signingPath $keyFile
    $passwordPath = Join-Path $signingPath $passwordFile
    if (-not (Test-Path -LiteralPath $keystore -PathType Leaf) -or -not (Test-Path -LiteralPath $passwordPath -PathType Leaf)) {
        throw 'The Android beta signing files are incomplete. Restore both files from the signing backup.'
    }
    $password = ConvertTo-SecureString (Get-Content -LiteralPath $passwordPath -Raw).Trim()
    $env:LIMITLESS_ANDROID_BETA_SIGNING_PASSWORD = ConvertFrom-SecureString $password -AsPlainText

    $apkDirectory = (New-Item -ItemType Directory -Path (Join-Path $androidProject 'app/build/outputs/limitless-beta') -Force).FullName
    $unsignedApk = Join-Path $androidProject 'app/build/outputs/apk/privateRelease/app-privateRelease-unsigned.apk'
    $signedApk = Join-Path $apkDirectory "limitless-beta-$VersionCode.apk"
    $pendingApk = Join-Path $apkDirectory ("pending-$([Guid]::NewGuid().ToString('N')).apk")
    & $signer sign --ks $keystore --ks-key-alias $keyName --ks-pass env:LIMITLESS_ANDROID_BETA_SIGNING_PASSWORD --out $pendingApk $unsignedApk
    if ($LASTEXITCODE -ne 0) { throw 'Android beta signing failed.' }
    & $signer verify $pendingApk
    if ($LASTEXITCODE -ne 0) { throw 'Android beta signature verification failed.' }
    [IO.File]::Move($pendingApk, $signedApk, $true)
    "Signed Android beta APK: $signedApk"
    Get-FileHash -LiteralPath $signedApk -Algorithm SHA256
} finally {
    Remove-Item Env:LIMITLESS_ANDROID_BETA_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    $lock.Dispose()
    if ($pendingApk) {
        [IO.File]::Delete($pendingApk)
        [IO.File]::Delete("$pendingApk.idsig")
    }
    if ($staging) {
        [IO.File]::Delete((Join-Path $staging 'limitless-beta.p12'))
        [IO.File]::Delete((Join-Path $staging 'password.dpapi'))
        [IO.Directory]::Delete($staging)
    }
}
