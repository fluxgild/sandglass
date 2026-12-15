import { convertFileSrc } from '@tauri-apps/api/core';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useRef, useState } from 'react';

import { t } from '../../i18n';
function stamp(time: number) {
  return Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');
}

export function MaterialVideo({ token }: { token: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => setFailed(true));
    else video.pause();
  };
  if (failed) return <p role="alert" className="m-auto p-5">{t('无法播放这段视频，请用默认应用打开')}</p>;
  return <>
    <video ref={ref} playsInline preload="metadata" src={convertFileSrc(token, 'sgvideo')}
      onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onDurationChange={e => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
      onTimeUpdate={e => setTime(e.currentTarget.currentTime)} onError={() => setFailed(true)}
      className="min-h-0 flex-1 cursor-pointer object-contain" />
    <div className="flex items-center gap-3 border-t border-[var(--hairline)] px-4 py-2">
      <button type="button" className="sg-menu-item" aria-label={playing ? t('暂停') : t('播放')} onClick={toggle}>
        {playing ? <Pause size={16}/> : <Play size={16}/>}
      </button>
      <span className="font-mono-num text-xs">{stamp(time)}</span>
      <input className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--hairline-strong)] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--accent)]"
        style={{ backgroundImage: 'linear-gradient(to right, var(--accent) ' + (duration ? 100 * time / duration : 0) + '%, transparent 0)' }}
        type="range" aria-label={t('播放位置')} aria-valuetext={stamp(time)} max={duration} disabled={!duration} step={0.1}
        value={time} onChange={e => { if (ref.current) ref.current.currentTime = e.target.valueAsNumber; }} />
      <span className="font-mono-num text-xs">{stamp(duration)}</span>
      <button type="button" className="sg-menu-item" aria-label={muted ? t('取消静音') : t('静音')}
        onClick={() => { if (ref.current) ref.current.muted = !muted; setMuted(!muted); }}>
        {muted ? <VolumeX size={16}/> : <Volume2 size={16}/>}
      </button>
    </div>
  </>;
}
