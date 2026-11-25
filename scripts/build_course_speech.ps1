param([string]$EpisodeId = 'c5e3162fc2ace45b5f5e6953cba2f642')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$coursePath = Join-Path $root "courses/$EpisodeId.json"
$course = Get-Content -LiteralPath $coursePath -Raw -Encoding UTF8 | ConvertFrom-Json
$texts = @('Podlingora voice test.')
foreach ($item in $course.vocab) { $texts += $item.word; $texts += $item.example }
foreach ($item in $course.expressions) { $texts += $item.text; $texts += $item.example }
foreach ($group in $course.patterns) { foreach ($item in $group) {
    $texts += $item.text; $texts += $item.example
    foreach ($scene in $item.scenarios) { $texts += $scene.reference_answer }
} }
$folder = Join-Path $root "audio/$EpisodeId"
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice('Microsoft Zira Desktop')
$map = [ordered]@{}
$index = 0
try {
    foreach ($text in ($texts | Where-Object { $_ } | Select-Object -Unique)) {
        $index++
        $file = '{0:D3}.wav' -f $index
        $synth.SetOutputToWaveFile((Join-Path $folder $file))
        $synth.Speak($text)
        $synth.SetOutputToNull()
        $map[$text.Trim()] = "../audio/$EpisodeId/$file"
    }
} finally { $synth.Dispose() }
$map | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $folder 'manifest.json') -Encoding UTF8
Write-Output "Generated $index English speech files."
