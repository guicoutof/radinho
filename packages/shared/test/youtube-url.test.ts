import { describe, expect, it } from "vitest";
import { extractVideoId } from "../src/youtube-url.ts";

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
