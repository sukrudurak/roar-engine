/**
 * Roar Create sends the user's Hugging Face token only to Hugging Face's own hosts (ROAR-038).
 * The model's download address comes from the remote Space's reply, so it must not be trusted with the token.
 */
const ALLOWED = [/^huggingface\.co$/, /\.huggingface\.co$/, /\.hf\.space$/];

export function isHuggingFaceUrl(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && ALLOWED.some((re) => re.test(u.hostname));
}

/** Headers for downloading a file the Space returned: the token only when the address is Hugging Face's own. */
export function downloadHeaders(url: string, token: string): Record<string, string> {
  return token.startsWith('hf_') && isHuggingFaceUrl(url) ? { Authorization: `Bearer ${token}` } : {};
}
