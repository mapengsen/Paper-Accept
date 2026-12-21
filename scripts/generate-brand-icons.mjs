/**
 * Brand PNG icon generator for Accept paper.
 * Renders crisp anti-aliased icons (16, 32, 48, 128) featuring the emerald
 * badge with bold two-line "Paper" / "Accept" typography.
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

function Render-PaperAcceptIcon([int]$targetSize, [string]$outFile) {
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
  $pad = if ($isTiny) { 8 } else { 14 }
  $radius = if ($isTiny) { 90 } else { 110 }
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
  $rimPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(100, 167, 243, 208), 8)
  $g.DrawPath($rimPen, $rimPath)

  # 2) Subtle check accent at top on larger icons
  if (-not $isTiny) {
    $chkPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(220, 167, 243, 208), 16)
    $chkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $chkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $chkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $pts = @(
      (New-Object System.Drawing.PointF(222, 74)),
      (New-Object System.Drawing.PointF(246, 98)),
      (New-Object System.Drawing.PointF(292, 52))
    )
    $g.DrawLines($chkPen, $pts)
    $chkPen.Dispose()
  }

  # 3) Line 1: Bold crisp white "Paper" on emerald background
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

  $paperFontSize = if ($isTiny) { 142 } else { 126 }
  $paperFont = New-Object System.Drawing.Font("Segoe UI", $paperFontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $shadowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(70, 4, 47, 46))
  $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))

  $paperY = if ($isTiny) { 32 } else { 100 }
  $paperH = if ($isTiny) { 205 } else { 158 }
  $g.DrawString("Paper", $paperFont, $shadowBrush, (New-Object System.Drawing.RectangleF(0, ($paperY + 6), $S, $paperH)), $sf)
  $g.DrawString("Paper", $paperFont, $whiteBrush, (New-Object System.Drawing.RectangleF(0, $paperY, $S, $paperH)), $sf)

  # 4) Line 2: High-contrast crisp white pill + bold dark-emerald "Accept"
  $pillX = if ($isTiny) { 22 } else { 38 }
  $pillY = if ($isTiny) { 248 } else { 270 }
  $pillW = $S - 2 * $pillX
  $pillH = if ($isTiny) { 222 } else { 184 }
  $pillR = if ($isTiny) { 56 } else { 54 }

  $pillPath = New-RoundedRectPath $pillX $pillY $pillW $pillH $pillR
  $pillBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(252, 255, 255, 255))
  $g.FillPath($pillBrush, $pillPath)

  $acceptFontSize = if ($isTiny) { 122 } else { 114 }
  $acceptFont = New-Object System.Drawing.Font("Segoe UI", $acceptFontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 6, 95, 70))
  $acceptRect = New-Object System.Drawing.RectangleF($pillX, ($pillY - 6), $pillW, ($pillH + 6))
  $g.DrawString("Accept", $acceptFont, $textBrush, $acceptRect, $sf)

  # Downsample cleanly to targetSize
  $outBmp = New-Object System.Drawing.Bitmap($targetSize, $targetSize, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $og = [System.Drawing.Graphics]::FromImage($outBmp)
  $og.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $og.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $og.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $og.DrawImage($bmp, 0, 0, $targetSize, $targetSize)

  $outBmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)

  $sf.Dispose(); $textBrush.Dispose(); $acceptFont.Dispose(); $paperFont.Dispose()
  $shadowBrush.Dispose(); $whiteBrush.Dispose(); $pillBrush.Dispose(); $pillPath.Dispose()
  $rimPen.Dispose(); $rimPath.Dispose(); $bgBrush.Dispose(); $bgPath.Dispose()
  $og.Dispose(); $outBmp.Dispose(); $g.Dispose(); $bmp.Dispose()
}

$outDir = "${OUT_DIR.replace(/\\/g, '\\\\')}"
foreach ($sz in @(16, 32, 48, 128)) {
  $file = Join-Path $outDir ("icon-" + $sz + ".png")
  Render-PaperAcceptIcon $sz $file
  Write-Host ("Generated " + $file)
}
`;

execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'inherit' });
