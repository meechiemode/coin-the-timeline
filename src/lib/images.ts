const IMAGE_HOSTS = new Set(["pbs.twimg.com", "video.twimg.com", "ton.twimg.com"]);

export function isAllowedImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && IMAGE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function upgradeImageUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.hostname !== "pbs.twimg.com") return value;
    if (url.pathname.includes("/profile_images/")) {
      url.pathname = url.pathname.replace(/_(normal|bigger|mini|200x200|400x400)(\.[a-z0-9]+)$/i, "$2");
      url.search = "";
      return url.toString();
    }
    if (url.pathname.includes("/media/") || url.pathname.includes("/amplify_video_thumb/")) {
      url.searchParams.set("name", "large");
      return url.toString();
    }
    return url.toString();
  } catch {
    return value;
  }
}

export function sniffImageMime(bytes: Uint8Array, headerMime: string): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  if (headerMime.startsWith("image/")) return headerMime.split(";")[0] || "image/jpeg";
  return "image/jpeg";
}

export function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/gif") return "gif";
  if (mime === "image/webp") return "webp";
  return "jpg";
}
