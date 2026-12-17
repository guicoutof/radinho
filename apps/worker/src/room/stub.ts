/** Nome da única sala da v1. O modelo já aceita várias salas no futuro. */
export const MAIN_ROOM = "main";

export function getRoom(env: Env) {
  return env.ROOM.get(env.ROOM.idFromName(MAIN_ROOM));
}
