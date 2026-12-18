import "./zod-setup.ts"; // primeiro: configura o Zod antes de qualquer schema
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ensureSession } from "./api/http.ts";
import { loadYouTubeApi } from "./player/youtube-player.ts";
import { WsClient } from "./realtime/ws-client.ts";
import { useRadio } from "./store/radio-store.ts";
import { JoinScreen } from "./ui/JoinScreen.tsx";
import { RadioScreen } from "./ui/RadioScreen.tsx";
import "./ui/styles.css";

function useRadioConnection() {
  useEffect(() => {
    const { setMe, setConnection, handleMessage } = useRadio.getState();
    ensureSession().then(
      (s) => setMe({ sessionId: s.sessionId, nickname: s.nickname }),
      () => undefined,
    );
    const client = new WsClient({ onMessage: handleMessage, onState: setConnection });
    useRadio.getState().setChatSender((text) => client.sendChat(text));
    client.start();
    return () => client.stop();
  }, []);
}

function App() {
  useRadioConnection();
  const joined = useRadio((s) => s.joined);

  // Carrega a IFrame API já na tela de entrada, para o player nascer rápido
  // depois do clique e ainda dentro da liberação de autoplay do navegador.
  useEffect(() => {
    loadYouTubeApi().catch(() => undefined);
  }, []);

  return joined ? <RadioScreen /> : <JoinScreen />;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root não encontrado");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
