# Decodes a photo (JPEG, PNG...) into raw 32-bit BGRA for cut-head.mjs, which has no JPEG decoder:
#   powershell -File tools/person/decode-photo.ps1 headshot.jpg C:\temp\photo.bgra
# writes photo.bgra and photo.bgra.size ("width height stride"). Keep both outside the repo.
param([Parameter(Mandatory)][string]$Photo, [Parameter(Mandatory)][string]$Out)
Add-Type -AssemblyName System.Drawing
$b = New-Object System.Drawing.Bitmap (Resolve-Path $Photo).Path
$r = New-Object System.Drawing.Rectangle 0, 0, $b.Width, $b.Height
$d = $b.LockBits($r, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$bytes = New-Object byte[] ($d.Stride * $b.Height)
[System.Runtime.InteropServices.Marshal]::Copy($d.Scan0, $bytes, 0, $bytes.Length)
$b.UnlockBits($d)
[System.IO.File]::WriteAllBytes($Out, $bytes)
"$($b.Width) $($b.Height) $($d.Stride)" | Out-File -Encoding ascii "$Out.size"
$b.Dispose()
