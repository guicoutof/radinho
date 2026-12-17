/** Tipo do contexto do Hono: bindings do Worker e variáveis por requisição. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    /** Preenchido pelo middleware de autenticação (passo 3). */
    sessionId: string;
  };
};
