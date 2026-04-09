"use client";

interface NicknameModalProps {
  tempNickname: string;
  onTempNicknameChange: (nickname: string) => void;
  onJoin: () => void;
}

export function NicknameModal({
  tempNickname,
  onTempNicknameChange,
  onJoin,
}: NicknameModalProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 text-white px-4">
      <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-2xl p-6 shadow-xl">
        <div className="mb-4 text-center">
          <div className="mx-auto mb-3 w-12 h-12 rounded-full bg-violet-500 flex items-center justify-center text-xl">
            🎧
          </div>
          <h1 className="text-2xl font-bold">Entrar na sala</h1>
          <p className="text-slate-300 mt-1">
            Escolha seu apelido para entrar no room
          </p>
        </div>
        <div className="space-y-3">
          <label className="text-sm text-slate-300">Apelido</label>
          <input
            value={tempNickname}
            onChange={(e) => onTempNicknameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onJoin();
            }}
            className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-violet-400"
            placeholder="Seu apelido"
            maxLength={20}
            autoFocus
          />
          <button
            onClick={onJoin}
            className="w-full px-3 py-2 rounded-lg bg-violet-500 text-white font-semibold hover:bg-violet-400 transition"
          >
            Entrar no room
          </button>
          <p className="text-xs text-slate-400">
            Seu apelido será armazenado no browser e carregado automaticamente na
            próxima visita.
          </p>
        </div>
      </div>
    </div>
  );
}
