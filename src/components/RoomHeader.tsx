"use client";

import { Music, Users } from "lucide-react";

interface RoomHeaderProps {
  listenersOnline: number;
}

export function RoomHeader({ listenersOnline }: RoomHeaderProps) {
  return (
    <header className="bg-slate-800 p-4 flex items-center justify-between border-b border-slate-700">
      <div className="flex items-center space-x-3">
        <div className="w-10 h-10 bg-gradient-to-r from-purple-500 to-pink-500 rounded-full flex items-center justify-center">
          <Music className="w-5 h-5" />
        </div>
        <h1 className="text-xl font-bold">Radinho</h1>
      </div>

      <div className="flex items-center space-x-2 bg-slate-700 px-3 py-1 rounded-full">
        <Users className="w-4 h-4 text-emerald-400" />
        <span className="text-sm">{listenersOnline} Listeners Online</span>
      </div>
    </header>
  );
}
