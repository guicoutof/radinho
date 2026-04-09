"use client";

import { Button } from "@/components/ui/button";
import { Volume2, VolumeX } from "lucide-react";
import { Slider } from "@/components/Slider/slider";

interface PlayerControlsProps {
  volume: number;
  isMuted: boolean;
  onVolumeChange: (volume: number) => void;
  onMuteToggle: () => void;
}

export function PlayerControls({
  volume,
  isMuted,
  onVolumeChange,
  onMuteToggle,
}: PlayerControlsProps) {
  return (
    <div className="flex items-center justify-center space-x-4">
      <Button
        size="sm"
        variant="ghost"
        onClick={onMuteToggle}
        className="hover:bg-slate-700"
      >
        {isMuted ? (
          <VolumeX className="w-5 h-5 text-pink-500" />
        ) : (
          <Volume2 className="w-5 h-5 text-slate-400" />
        )}
      </Button>
      <div className="w-64 bg-slate-700 h-2 rounded-full">
        <Slider
          value={[volume]}
          onValueChange={(val) => onVolumeChange(val[0])}
          className="h-2 rounded-full transition-all duration-200"
        />
      </div>
      <span className="text-sm text-slate-400 w-8 text-right">{volume}%</span>
    </div>
  );
}
