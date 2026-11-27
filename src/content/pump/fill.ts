import { isForbiddenControl, isSocialDisclosure, type LaunchDraft } from "../../lib/launch";

export interface FillResult {
  filled: string[];
  missing: string[];
  notes: string[];
}

export function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  const limit = element.maxLength > 0 ? element.maxLength : value.length;
  descriptor?.set?.call(element, value.slice(0, limit));
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

export function setFileInput(element: HTMLInputElement, file: File): void {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  element.files = transfer.files;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

export function fillPumpForm(doc: Document, draft: LaunchDraft, image?: File): FillResult {
  const filled: string[] = [];
  const missing: string[] = [];
  const notes: string[] = [];

  const name = findField(doc, "#name", /coin name|name your coin/);
  const ticker = findField(doc, "#ticker", /ticker/);
  const description = findDescription(doc);
  writeField("name", name, draft.name, filled, missing);
  writeField("ticker", ticker, draft.ticker, filled, missing);
  writeField("description", description, draft.description, filled, missing);

  let twitter = findTwitter(doc);
  if (!twitter) {
    const opener = findSocialOpener(doc);
    const tries = Number(opener?.dataset.tcTries || "0");
    if (opener && opener.getAttribute("aria-expanded") !== "true" && tries < 2) {
      opener.dataset.tcTries = String(tries + 1);
      opener.click();
      notes.push("Opened social links.");
      twitter = findTwitter(doc);
    }
  }
  writeField("x", twitter, draft.tweetUrl, filled, missing);

  const file = findImageInput(doc);
  if (!image) {
    notes.push("No image was available to attach.");
  } else if (!file) {
    missing.push("image");
  } else if (file.files && file.files.length > 0) {
    filled.push("image");
  } else {
    try {
      setFileInput(file, image);
      filled.push("image");
    } catch {
      missing.push("image");
      notes.push("The image could not be attached to the file input.");
    }
  }

  return { filled, missing, notes };
}

function writeField(
  key: string,
  element: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
  filled: string[],
  missing: string[],
): void {
  if (!element || isSensitive(element)) {
    missing.push(key);
    return;
  }
  if (element.value === value) {
    filled.push(key);
    return;
  }
  if (element.value && element.dataset.tcFilled === "1") {
    filled.push(key);
    return;
  }
  if (element.value && document.activeElement === element) {
    missing.push(key);
    return;
  }
  setNativeValue(element, value);
  element.dataset.tcFilled = "1";
  filled.push(key);
}

function findField(doc: Document, selector: string, pattern: RegExp): HTMLInputElement | null {
  const direct = doc.querySelector(selector);
  if (direct instanceof HTMLInputElement && !isSensitive(direct)) return direct;
  for (const input of doc.querySelectorAll("input")) {
    if (!(input instanceof HTMLInputElement) || input.type === "file" || input.type === "hidden") continue;
    if (isSensitive(input)) continue;
    if (pattern.test(fieldBlob(input))) return input;
  }
  return null;
}

function findDescription(doc: Document): HTMLTextAreaElement | null {
  const areas = [...doc.querySelectorAll("textarea")].filter((area) => area instanceof HTMLTextAreaElement) as HTMLTextAreaElement[];
  return areas.find((area) => /description/.test(fieldBlob(area)) && !/report|wrong|private/.test(fieldBlob(area))) ?? null;
}

function findTwitter(doc: Document): HTMLInputElement | null {
  for (const input of doc.querySelectorAll("input")) {
    if (!(input instanceof HTMLInputElement) || input.type === "file" || input.type === "hidden") continue;
    if (isSensitive(input)) continue;
    const blob = fieldBlob(input);
    if (/telegram|website/.test(blob) && !/twitter|\bx link\b/.test(blob)) continue;
    if (/twitter|\bx link\b|x\.com/.test(blob)) return input;
  }
  return null;
}

function findSocialOpener(doc: Document): HTMLButtonElement | null {
  for (const button of doc.querySelectorAll("button")) {
    const label = button.textContent || "";
    if (isForbiddenControl(label)) continue;
    if (isSocialDisclosure(label)) return button;
  }
  return null;
}

function findImageInput(doc: Document): HTMLInputElement | null {
  const files = [...doc.querySelectorAll('input[type="file"]')].filter((input) => input instanceof HTMLInputElement) as HTMLInputElement[];
  const ranked = files.filter((input) => /image|jpg|png|gif|webp|video/.test((input.getAttribute("accept") || "").toLowerCase()));
  const preferred = ranked.find((input) => /select video or image|upload/.test((input.closest("div")?.textContent || "").toLowerCase()) && !/banner/.test((input.closest("section")?.textContent || "").toLowerCase().slice(0, 80)));
  return preferred ?? ranked.find((input) => !/banner/.test(fieldBlob(input))) ?? ranked[0] ?? null;
}

function fieldBlob(element: HTMLElement): string {
  const id = element.getAttribute("id");
  const label = id ? element.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent || "" : "";
  const wrapped = element.closest("label")?.textContent || "";
  return `${element.getAttribute("placeholder") || ""} ${element.getAttribute("name") || ""} ${element.getAttribute("aria-label") || ""} ${element.id} ${label} ${wrapped}`.toLowerCase();
}

function isSensitive(element: HTMLElement): boolean {
  return /private key|seed phrase|secret|mnemonic|wallet address/.test(fieldBlob(element));
}
