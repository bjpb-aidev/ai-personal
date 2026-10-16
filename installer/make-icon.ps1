# Draws the My Compass icon (Evergreen & Stone: spruce disc, white compass needle) and writes a multi-size .ico
# with PNG frames (16, 32, 48, 64, 128, 256). Run: powershell -ExecutionPolicy Bypass -File installer\make-icon.ps1
Add-Type -AssemblyName System.Drawing
$sizes = 16, 32, 48, 64, 128, 256
$frames = foreach ($s in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.Clear([System.Drawing.Color]::Transparent)
  $spruce = [System.Drawing.ColorTranslator]::FromHtml('#1E4D45')
  $stone = [System.Drawing.ColorTranslator]::FromHtml('#DDA442')
  $pad = [Math]::Max(1, $s * 0.04)
  $g.FillEllipse((New-Object System.Drawing.SolidBrush $spruce), $pad, $pad, $s - 2 * $pad, $s - 2 * $pad)
  $ring = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(90, 255, 255, 255)), ([Math]::Max(1, $s * 0.04))
  $r = $s * 0.30; $c = $s / 2
  $g.DrawEllipse($ring, $c - $r * 1.25, $c - $r * 1.25, $r * 2.5, $r * 2.5)
  # Needle: north half white, south half amber, rotated 45 degrees
  $g.TranslateTransform($c, $c); $g.RotateTransform(45)
  $w = $s * 0.13; $l = $s * 0.34
  $north = [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 0, (-$l)), (New-Object System.Drawing.PointF $w, 0), (New-Object System.Drawing.PointF (-$w), 0))
  $south = [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 0, $l), (New-Object System.Drawing.PointF $w, 0), (New-Object System.Drawing.PointF (-$w), 0))
  $g.FillPolygon([System.Drawing.Brushes]::White, $north)
  $g.FillPolygon((New-Object System.Drawing.SolidBrush $stone), $south)
  $g.ResetTransform()
  $ms = New-Object System.IO.MemoryStream
  if ($s -ge 256) {
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)   # large frame: PNG
  } else {
    # small frames: 32-bit DIB (BITMAPINFOHEADER, bottom-up BGRA rows, then the 1-bit AND mask), readable everywhere
    $w = New-Object System.IO.BinaryWriter $ms
    $w.Write([UInt32]40); $w.Write([Int32]$s); $w.Write([Int32]($s * 2)); $w.Write([UInt16]1); $w.Write([UInt16]32)
    $w.Write([UInt32]0); $w.Write([UInt32]0); $w.Write([Int32]0); $w.Write([Int32]0); $w.Write([UInt32]0); $w.Write([UInt32]0)
    for ($y = $s - 1; $y -ge 0; $y--) { for ($x = 0; $x -lt $s; $x++) { $p = $bmp.GetPixel($x, $y); $w.Write([Byte]$p.B); $w.Write([Byte]$p.G); $w.Write([Byte]$p.R); $w.Write([Byte]$p.A) } }
    $maskRow = [int]([Math]::Ceiling($s / 32) * 4)
    $w.Write((New-Object byte[] ($maskRow * $s)))
    $w.Flush()
  }
  $g.Dispose(); $bmp.Dispose()
  ,@($s, $ms.ToArray())
}
$out = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter $out
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$frames.Count)
$offset = 6 + 16 * $frames.Count
foreach ($f in $frames) {
  $s = $f[0]; $data = $f[1]
  $dim = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([Byte]$dim); $bw.Write([Byte]$dim); $bw.Write([Byte]0); $bw.Write([Byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]$data.Length); $bw.Write([UInt32]$offset)
  $offset += $data.Length
}
foreach ($f in $frames) { $bw.Write([byte[]]$f[1]) }
$bw.Flush()
$target = Join-Path $PSScriptRoot 'my-compass.ico'
[IO.File]::WriteAllBytes($target, $out.ToArray())
"Wrote $target ($($out.Length) bytes)"
