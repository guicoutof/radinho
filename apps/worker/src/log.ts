// Logs estruturados em JSON (seção 13 do LLD).

type LogFields = Record<string, string | number | boolean | null | undefined>;

/** Só os 8 primeiros caracteres do sessionId vão para os logs. */
export function shortSid(sessionId: string): string {
  return sessionId.slice(0, 8);
}

export function logEvent(event: string, fields: LogFields = {}): void {
  console.log(JSON.stringify({ event, ...fields }));
}
