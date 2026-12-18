import { describe, expect, it } from "vitest";
import { extractPlaylistId, extractVideoId, isYouTubeUrl } from "../src/youtube-url.ts";

const ID = "dQw4w9WgXcQ";

describe("extractVideoId", () => {
  it.each([
    [ID],
    [`  ${ID}  `],
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://youtube.com/watch?v=${ID}&t=42s`],
    [`https://www.youtube.com/watch?list=PL123&v=${ID}`],
    [`http://m.youtube.com/watch?v=${ID}`],
    [`https://music.youtube.com/watch?v=${ID}&feature=share`],
    [`www.youtube.com/watch?v=${ID}`],
    [`https://youtu.be/${ID}`],
    [`https://youtu.be/${ID}?si=abc&t=10`],
    [`youtu.be/${ID}`],
    [`https://www.youtube.com/shorts/${ID}`],
    [`https://youtube.com/shorts/${ID}?feature=share`],
    [`https://www.youtube.com/embed/${ID}`],
    [`https://WWW.YOUTUBE.COM/watch?v=${ID}`],
  ])("aceita %s", (input) => {
    expect(extractVideoId(input)).toBe(ID);
  });

  it.each([
    [""],
    ["dQw4w9WgXc"], // 10 caracteres
    ["dQw4w9WgXcQQ"], // 12 caracteres
    ["dQw4w9WgXc!"],
    ["https://www.youtube.com/watch"],
    ["https://www.youtube.com/watch?v=curto"],
    [`https://www.youtube.com/watch?v=${ID}x`],
    ["https://www.youtube.com/"],
    ["https://youtu.be/"],
    [`https://www.youtube.com/channel/${ID}`],
    [`https://vimeo.com/${ID}`],
    [`https://evil.com/watch?v=${ID}`],
    [`https://youtube.com.evil.com/watch?v=${ID}`],
    [`https://evilyoutube.com/watch?v=${ID}`],
    [`ftp://youtube.com/watch?v=${ID}`],
    [`javascript:alert(1)`],
    ["lofi hip hop radio"],
  ])("rejeita %s", (input) => {
    expect(extractVideoId(input)).toBeNull();
  });
});

const PL = "PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG";

describe("extractPlaylistId", () => {
  it.each([
    [`https://www.youtube.com/playlist?list=${PL}`],
    [`youtube.com/playlist?list=${PL}&si=abc`],
    [`https://music.youtube.com/playlist?list=${PL}`],
    [`https://www.youtube.com/watch?v=${ID}&list=${PL}&index=3`],
    [`https://www.youtube.com/watch?list=${PL}&v=${ID}`],
    [`https://youtu.be/${ID}?list=${PL}`],
    [`https://music.youtube.com/playlist?list=OLAK5uy_kQrDfW4dVe8hBhxhKQNCY7cF8SL3Ib1gM`],
    // mix aberto a partir de um vídeo, como o YouTube gera
    [`https://www.youtube.com/watch?v=eVli-tstM5E&list=RDeVli-tstM5E&start_radio=1&rv=eVli-tstM5E`],
    [`https://www.youtube.com/playlist?list=RDCLAK5uy_abcdefghijklmnop`],
  ])("aceita %s", (input) => {
    expect(extractPlaylistId(input)).toBe(new URL(input.startsWith("http") ? input : `https://${input}`).searchParams.get("list"));
  });

  it.each([
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://www.youtube.com/playlist?list=WL`], // privada
    [`https://www.youtube.com/playlist?list=LL`], // privada
    [`https://www.youtube.com/playlist?list=PL<script>`],
    [`https://evil.com/playlist?list=${PL}`],
    [PL],
    ["lofi hip hop"],
  ])("rejeita %s", (input) => {
    expect(extractPlaylistId(input)).toBeNull();
  });
});

describe("isYouTubeUrl", () => {
  it.each([[`https://www.youtube.com/channel/abc`], [`youtu.be/`], [`https://m.youtube.com/`]])("%s é do YouTube", (input) => {
    expect(isYouTubeUrl(input)).toBe(true);
  });
  it.each([[ID], ["lofi hip hop"], ["https://vimeo.com/1"], ["https://youtube.com.evil.com/watch"]])(
    "%s não é",
    (input) => {
      expect(isYouTubeUrl(input)).toBe(false);
    },
  );
});
