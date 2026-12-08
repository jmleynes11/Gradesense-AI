# Rasterizes native diagram SVG primitives using Windows System.Drawing.
param(
    [string]$InputSvg = (Join-Path $PSScriptRoot 'gradesense-ai-architecture.svg'),
    [string]$OutputPng = (Join-Path $PSScriptRoot 'gradesense-ai-architecture.png')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
[xml]$svg = Get-Content -LiteralPath $InputSvg -Raw
$bitmap = [System.Drawing.Bitmap]::new([int]$svg.svg.width, [int]$svg.svg.height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$format = [System.Drawing.StringFormat]::GenericTypographic.Clone()
$format.FormatFlags = $format.FormatFlags -bor [System.Drawing.StringFormatFlags]::NoWrap
function Color($value) { [System.Drawing.ColorTranslator]::FromHtml($value) }
foreach ($element in $svg.svg.g.ChildNodes) {
    if ($element.LocalName -eq 'ellipse') {
        $ellipseX = [float]$element.cx - [float]$element.rx
        $ellipseY = [float]$element.cy - [float]$element.ry
        $ellipseW = 2 * [float]$element.rx
        $ellipseH = 2 * [float]$element.ry
        $brush = [System.Drawing.SolidBrush]::new((Color $element.fill))
        $pen = [System.Drawing.Pen]::new((Color $element.stroke), [float]$element.GetAttribute('stroke-width'))
        $graphics.FillEllipse($brush, $ellipseX, $ellipseY, $ellipseW, $ellipseH)
        $graphics.DrawEllipse($pen, $ellipseX, $ellipseY, $ellipseW, $ellipseH)
        $brush.Dispose(); $pen.Dispose()
    } elseif ($element.LocalName -eq 'polygon') {
        $coordinates = [regex]::Matches($element.points, '-?\d+(?:\.\d+)?') | ForEach-Object { [float]$_.Value }
        $polygon = [System.Collections.Generic.List[System.Drawing.PointF]]::new()
        for ($i=0; $i -lt $coordinates.Count; $i+=2) {
            $polygon.Add([System.Drawing.PointF]::new($coordinates[$i],$coordinates[$i+1]))
        }
        $brush = [System.Drawing.SolidBrush]::new((Color $element.fill))
        $pen = [System.Drawing.Pen]::new((Color $element.stroke), 1.5)
        $graphics.FillPolygon($brush, $polygon.ToArray())
        $graphics.DrawPolygon($pen, $polygon.ToArray())
        $brush.Dispose(); $pen.Dispose()
    } elseif ($element.LocalName -eq 'rect') {
        $x = [float]$element.x; $y = [float]$element.y
        $w = [float]$element.width; $h = [float]$element.height
        $radius = [float]$element.rx
        $shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
        if ($radius -gt 0) {
            $d = $radius * 2
            $shape.AddArc($x, $y, $d, $d, 180, 90)
            $shape.AddArc(($x+$w-$d), $y, $d, $d, 270, 90)
            $shape.AddArc(($x+$w-$d), ($y+$h-$d), $d, $d, 0, 90)
            $shape.AddArc($x, ($y+$h-$d), $d, $d, 90, 90)
            $shape.CloseFigure()
        } else { $shape.AddRectangle([System.Drawing.RectangleF]::new($x,$y,$w,$h)) }
        $brush = [System.Drawing.SolidBrush]::new((Color $element.fill))
        $graphics.FillPath($brush, $shape)
        if ($element.stroke) {
            $pen = [System.Drawing.Pen]::new((Color $element.stroke), 1)
            $graphics.DrawPath($pen, $shape); $pen.Dispose()
        }
        $brush.Dispose(); $shape.Dispose()
    } elseif ($element.LocalName -eq 'text') {
        $style = [System.Drawing.FontStyle]::Regular
        if ([int]$element.GetAttribute('font-weight') -ge 600) { $style = [System.Drawing.FontStyle]::Bold }
        $font = [System.Drawing.Font]::new('Segoe UI', [float]$element.GetAttribute('font-size'), $style, [System.Drawing.GraphicsUnit]::Pixel)
        $ascent = $font.Size * $font.FontFamily.GetCellAscent($style) / $font.FontFamily.GetEmHeight($style)
        $brush = [System.Drawing.SolidBrush]::new((Color $element.fill))
        $textX = [float]$element.x
        if ($element.GetAttribute('text-anchor') -eq 'middle') {
            $textX -= $graphics.MeasureString($element.InnerText, $font, [int]::MaxValue, $format).Width / 2
        }
        $graphics.DrawString($element.InnerText, $font, $brush, [System.Drawing.PointF]::new($textX, ([float]$element.y-$ascent)), $format)
        $font.Dispose(); $brush.Dispose()
    } elseif ($element.LocalName -eq 'path') {
        $tokens = [regex]::Matches($element.d, '[MHVL]|-?\d+(?:\.\d+)?') | ForEach-Object { $_.Value }
        $points = [System.Collections.Generic.List[System.Drawing.PointF]]::new()
        $px = 0.0; $py = 0.0
        for ($i=0; $i -lt $tokens.Count;) {
            $command = $tokens[$i]; $i++
            switch ($command) {
                'M' { $px=[float]$tokens[$i]; $py=[float]$tokens[$i+1]; $i+=2 }
                'L' { $px=[float]$tokens[$i]; $py=[float]$tokens[$i+1]; $i+=2 }
                'H' { $px=[float]$tokens[$i]; $i++ }
                'V' { $py=[float]$tokens[$i]; $i++ }
            }
            $points.Add([System.Drawing.PointF]::new($px,$py))
        }
        $pen = [System.Drawing.Pen]::new((Color $element.stroke), [float]$element.GetAttribute('stroke-width'))
        if ($element.GetAttribute('stroke-dasharray')) { $pen.DashPattern = [float[]]@(3,2.5) }
        $graphics.DrawLines($pen, $points.ToArray())
        if (-not $element.GetAttribute('marker-end')) { $pen.Dispose(); continue }
        $last = $points[$points.Count-1]; $previous = $points[$points.Count-2]
        $angle = [Math]::Atan2(($last.Y-$previous.Y),($last.X-$previous.X))
        $head = [System.Drawing.PointF[]]@(
            $last,
            [System.Drawing.PointF]::new(($last.X-13*[Math]::Cos($angle)+5*[Math]::Sin($angle)),($last.Y-13*[Math]::Sin($angle)-5*[Math]::Cos($angle))),
            [System.Drawing.PointF]::new(($last.X-13*[Math]::Cos($angle)-5*[Math]::Sin($angle)),($last.Y-13*[Math]::Sin($angle)+5*[Math]::Cos($angle)))
        )
        $brush = [System.Drawing.SolidBrush]::new((Color $element.stroke))
        $graphics.FillPolygon($brush,$head)
        $pen.Dispose(); $brush.Dispose()
    }
}
$bitmap.Save($OutputPng, [System.Drawing.Imaging.ImageFormat]::Png)
$renderSize = "$($bitmap.Width) x $($bitmap.Height)"
$graphics.Dispose(); $bitmap.Dispose(); $format.Dispose()
Write-Output "Rendered $renderSize PNG."
