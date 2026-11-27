// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { fillPumpForm } from "../src/content/pump/fill";
import type { LaunchDraft } from "../src/lib/launch";

const draft: LaunchDraft = {
  tweetUrl: "https://x.com/alice/status/123",
  name: "Ice Cream Cat",
  ticker: "ICECREAM",
  description: "a cat on a board",
  createdAt: Date.now(),
};

describe("pump.fun create filler", () => {
  it("fills the draft and does not press create or touch a key field", () => {
    document.body.innerHTML = `
      <label for="name">Coin name</label>
      <input id="name" placeholder="Name your coin" />
      <label for="ticker">Ticker</label>
      <input id="ticker" maxlength="10" placeholder="Add a coin ticker (e.g. DOGE)" />
      <label>Description <span>(Optional)</span></label>
      <textarea placeholder="Write a short description"></textarea>
      <button type="button" id="social">Add social links (Optional)</button>
      <button type="button" id="create">Create coin</button>
      <input id="secret" placeholder="Enter private key here" />
      <div role="presentation"><input id="file" type="file" accept="image/png,image/jpeg" /></div>
    `;
    const social = document.getElementById("social") as HTMLButtonElement;
    const create = document.getElementById("create") as HTMLButtonElement;
    let created = 0;
    create.addEventListener("click", () => {
      created += 1;
    });
    social.addEventListener("click", () => {
      const input = document.createElement("input");
      input.setAttribute("aria-label", "X link");
      document.body.append(input);
    });

    const image = new File([new Uint8Array([137, 80, 78, 71])], "tweet-image.png", { type: "image/png" });
    const result = fillPumpForm(document, draft, image);

    expect((document.getElementById("name") as HTMLInputElement).value).toBe("Ice Cream Cat");
    expect((document.getElementById("ticker") as HTMLInputElement).value).toBe("ICECREAM");
    expect(document.querySelector("textarea")?.value).toBe("a cat on a board");
    expect(result.filled).toContain("x");
    expect((document.querySelector('[aria-label="X link"]') as HTMLInputElement).value).toBe(draft.tweetUrl);
    expect((document.getElementById("secret") as HTMLInputElement).value).toBe("");
    expect(created).toBe(0);
    expect(result.filled).toContain("name");
  });
});
