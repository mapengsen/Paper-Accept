/**
 * Brand PNG icon generator for Accept paper.
 * Renders crisp anti-aliased icons (16, 32, 48, 128) featuring the emerald
 * acceptance check badge and bold "Accept" wordmark.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT_DIR, 'assets', 'brand');

fs.mkdirSync(OUT_DIR, { recursive: true });

const psScript = `
Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Render-AcceptIcon([int]$targetSize, [string]$outFile) {
  # Render on a 512x512 master canvas then downsample with HighQualityBicubic
  $S = 512
  $bmp = New-Object System.Drawing.Bitmap($S, $S, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $isTiny = ($targetSize -le 32)

  # 1) Emerald-to-deep-teal rounded badge
  $pad = if ($isTiny) { 10 } else { 16 }
  $radius = if ($isTiny) { 96 } else { 112 }
  $bgPath = New-RoundedRectPath $pad $pad ($S - 2 * $pad) ($S - 2 * $pad) $radius
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.PointF(16, 12)),
    (New-Object System.Drawing.PointF(($S - 16), ($S - 12))),
    [System.Drawing.Color]::FromArgb(255, 16, 185, 129),
    [System.Drawing.Color]::FromArgb(255, 6, 78, 59)
  )
  $g.FillPath($bgBrush, $bgPath)

  # Subtle inner rim highlight
  $rimPath = New-RoundedRectPath ($pad + 8) ($pad + 8) ($S - 2 * ($pad + 8)) ($S - 2 * ($pad + 8)) ($radius - 8)
  $rimPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(95, 167, 243, 208), 8)
  $g.DrawPath($rimPen, $rimPath)

  # 2) Top white checkmark seal
  if ($isTiny) {
    # Compact crisp check mark at top so "Accept" gets maximum toolbar clarity
    $chkPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(245, 236, 253, 245), 34)
    $chkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $chkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $chkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $pts = @(
      (New-Object System.Drawing.PointF(186, 134)),
      (New-Object System.Drawing.PointF(238, 186)),
      (New-Object System.Drawing.PointF(336, 86))
    )
    $g.DrawLines($chkPen, $pts)
    $chkPen.Dispose()
  } else {
    $haloBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46, 255, 255, 255))
    $g.FillEllipse($haloBrush, 168, 66, 176, 176)
    $sealBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(248, 255, 255, 255))
    $g.FillEllipse($sealBrush, 188, 86, 136, 136)
    $chkPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 15, 118, 110), 22)
    $chkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $chkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $chkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $pts = @(
      (New-Object System.Drawing.PointF(220, 156)),
      (New-Object System.Drawing.PointF(246, 182)),
      (New-Object System.Drawing.PointF(296, 128))
    )
    $g.DrawLines($chkPen, $pts)
    $haloBrush.Dispose()
    $sealBrush.Dispose()
    $chkPen.Dispose()
  }

  # 3) High-contrast white wordmark pill + bold "Accept" text
  $pillX = if ($isTiny) { 26 } else { 44 }
  $pillY = if ($isTiny) { 242 } else { 278 }
  $pillW = $S - 2 * $pillX
  $pillH = if ($isTiny) { 210 } else { 166 }
  $pillR = if ($isTiny) { 54 } else { 52 }

  $pillPath = New-RoundedRectPath $pillX $pillY $pillW $pillH $pillR
  $pillBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(252, 255, 255, 255))
  $g.FillPath($pillBrush, $pillPath)

  $fontSize = if ($isTiny) { 104 } else { 98 }
  $font = New-Object System.Drawing.Font("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 6, 95, 70))
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textRect = New-Object System.Drawing.RectangleF($pillX, ($pillY - 4), $pillW, ($pillH + 4))
  $g.DrawString("Accept", $font, $textBrush, $textRect, $sf)

  # Downsample cleanly to targetSize
  $outBmp = New-Object System.Drawing.Bitmap($targetSize, $targetSize, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $og = [System.Drawing.Graphics]::FromImage($outBmp)
  $og.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $og.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $og.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $og.DrawImage($bmp, 0, 0, $targetSize, $targetSize)

  $outBmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)

  $sf.Dispose(); $textBrush.Dispose(); $font.Dispose(); $pillBrush.Dispose(); $pillPath.Dispose()
  $rimPen.Dispose(); $rimPath.Dispose(); $bgBrush.Dispose(); $bgPath.Dispose()
  $og.Dispose(); $outBmp.Dispose(); $g.Dispose(); $bmp.Dispose()
}

$outDir = "${OUT_DIR.replace(/\\/g, '\\\\')}"
foreach ($sz in @(16, 32, 48, 128)) {
  $file = Join-Path $outDir ("icon-" + $sz + ".png")
  Render-AcceptIcon $sz $file
  Write-Host ("Generated " + $file)
}
`;

execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'inherit' });
