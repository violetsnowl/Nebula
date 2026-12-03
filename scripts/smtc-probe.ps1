# Read / control Windows system media sessions (SMTC: volume flyout, lock screen). PowerShell 5.1.
# Usage: powershell -NoProfile -File scripts/smtc-probe.ps1 [-AppFilter top.lyrae.app] [-Action next|prev|play|pause|toggle] [-WatchSeconds N -IntervalMs 500]
# Prints one JSON line: { total, sessions: [ { app, title, artist, album, status, hasThumbnail, thumbnailBytes, position, duration, controls } ] }
# -WatchSeconds N: instead of one object, print one JSON line per sample ({ t: epoch ms, ... }) every -IntervalMs for N seconds.
# Only sessions whose SourceAppUserModelId contains -AppFilter are read or controlled (other apps are never touched).
# Keep this file ASCII-only (PowerShell 5.1 reads BOM-less files as ANSI).
param([string]$AppFilter = 'top.lyrae.app', [string]$Action = '', [int]$WatchSeconds = 0, [int]$IntervalMs = 500)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
if (-not $AppFilter) { throw 'AppFilter must not be empty' }
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$task.Wait(15000)
  return $task.Result
}
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$mgr = Await ($mgrType::RequestAsync()) $mgrType

function Sample([bool]$withThumb, [string]$act) {
  $all = @($mgr.GetSessions())
  $out = @()
  foreach ($s in $all) {
    if ($s.SourceAppUserModelId -notlike "*$AppFilter*") { continue }
    $props = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $info = $s.GetPlaybackInfo()
    $tl = $s.GetTimelineProperties()
    $thumbBytes = 0
    $thumbError = ''
    if ($withThumb -and $props.Thumbnail) {
      try {
        $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        $thumbBytes = [int]$stream.Size
        try { $stream.Close() } catch { }
      } catch { $thumbBytes = -1; $thumbError = $_.Exception.Message }
    }
    $item = [ordered]@{
      app            = $s.SourceAppUserModelId
      title          = $props.Title
      artist         = $props.Artist
      album          = $props.AlbumTitle
      status         = [string]$info.PlaybackStatus
      hasThumbnail   = [bool]$props.Thumbnail
      thumbnailBytes = $thumbBytes
      thumbnailError = $thumbError
      position       = [math]::Round($tl.Position.TotalSeconds, 1)
      positionNow    = [math]::Round($tl.Position.TotalSeconds + $(if ([string]$info.PlaybackStatus -eq 'Playing') { ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds } else { 0 }), 1)
      duration       = [math]::Round($tl.EndTime.TotalSeconds, 1)
      controls       = @{ next = $info.Controls.IsNextEnabled; prev = $info.Controls.IsPreviousEnabled; play = $info.Controls.IsPlayEnabled; pause = $info.Controls.IsPauseEnabled; seek = $info.Controls.IsPlaybackPositionEnabled }
    }
    if ($act) {
      $r = switch ($act) {
        'next'   { Await ($s.TrySkipNextAsync()) ([bool]) }
        'prev'   { Await ($s.TrySkipPreviousAsync()) ([bool]) }
        'play'   { Await ($s.TryPlayAsync()) ([bool]) }
        'pause'  { Await ($s.TryPauseAsync()) ([bool]) }
        'toggle' { Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
        default  { throw "unknown action $act" }
      }
      $item.actionResult = [bool]$r
    }
    $out += $item
  }
  return @{ total = $all.Count; sessions = $out }
}

if ($WatchSeconds -gt 0) {
  $end = [DateTime]::UtcNow.AddSeconds($WatchSeconds)
  while ([DateTime]::UtcNow -lt $end) {
    $r = Sample $false ''
    $r.t = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    [Console]::Out.WriteLine(($r | ConvertTo-Json -Depth 5 -Compress))
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds $IntervalMs
  }
} else {
  (Sample $true $Action) | ConvertTo-Json -Depth 5 -Compress
}
