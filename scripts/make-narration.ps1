# Turns each caption of the user-journey video into a spoken clip with a voice built into Windows (runs offline; nothing is sent anywhere).
# Input:  submission/video/narration/timeline.json  (written by scripts/record-journey.mjs)
# Output: submission/video/narration/NN.wav and durations.json (seconds per clip, in caption order)
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/make-narration.ps1 [-Voice "Microsoft Zira Desktop"] [-Rate 1]
param([string]$Voice = "Microsoft Zira Desktop", [int]$Rate = 3)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$dir = Join-Path $PSScriptRoot "..\submission\video\narration"
$timeline = Get-Content (Join-Path $dir "timeline.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$durations = @()
foreach ($c in $timeline) {
  $file = Join-Path $dir ("{0:D2}.wav" -f [int]$c.i)
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.SelectVoice($Voice)
  $s.Rate = $Rate
  $s.SetOutputToWaveFile($file)
  $s.Speak([string]$c.text)
  $s.Dispose()
  # duration from the WAV header: data bytes / byte rate
  $bytes = [System.IO.File]::ReadAllBytes($file)
  $byteRate = [BitConverter]::ToInt32($bytes, 28)
  $durations += [math]::Round(($bytes.Length - 44) / $byteRate, 2)
}
($durations | ConvertTo-Json -Compress) | Set-Content -Path (Join-Path $dir "durations.json") -Encoding ascii
"{0} clips, {1:N1} seconds of speech in total" -f $durations.Count, (($durations | Measure-Object -Sum).Sum)
