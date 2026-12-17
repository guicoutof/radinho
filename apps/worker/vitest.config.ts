import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        // Valores falsos: os testes nunca usam os secrets reais do .dev.vars.
        bindings: {
          YT_API_KEY: "test-yt-key",
          // Chave aleatória de 32 bytes usada só nos testes.
          SESSION_HMAC_KEY: "MurEyoDbOaJozdEEYaXX7KzKhBIkg+3IYcxgDWmJvPQ=",
        },
      },
    }),
  ],
});
