/** SHA-256 of the user id for GA4/Clarity — never the raw id, email or name. Returns ""
 *  when hashing isn't available (non-HTTPS pages); callers then skip identifying the user. */
export async function hashUserId(userId: string): Promise<string> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    return "";
  }
  const data = new TextEncoder().encode(userId);
  const hash = await window.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
