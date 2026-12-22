/** Parents may type +91 or spaces; the server stores ten digits. */
export function cleanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  // Otherwise leave it alone: it may be a parent login ID.
  return digits.length === 10 ? digits : raw.trim();
}
