"use client";

interface ProgressBarProps {
  progress: number;
  currentTime: number;
  duration: number;
  formatTime: (sec: number) => string;
  onSeek?: (time: number) => void;
}

export function ProgressBar({
  progress,
  currentTime,
  duration,
  formatTime,
  onSeek,
}: ProgressBarProps) {
  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSeek || duration === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const percent = (e.clientX - rect.left) / rect.width;
    const newTime = percent * duration;
    onSeek(newTime);
  };

  return (
    <div className="flex items-center space-x-3 mb-4">
      <span className="text-sm text-slate-400">{formatTime(currentTime)}</span>
      <div
        className="flex-1 bg-slate-700 h-1 rounded-full cursor-pointer hover:h-2 transition-all"
        onClick={handleProgressClick}
        role="progressbar"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="bg-purple-400 h-full rounded-full transition-all duration-150"
          style={{ width: `${progress}%` }}
        ></div>
      </div>
      <span className="text-sm text-slate-400 w-12 text-right">
        {formatTime(duration)}
      </span>
    </div>
  );
}
