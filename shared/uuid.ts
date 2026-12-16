/**
 * Generates an RFC-4122 v4 UUID safely across both secure contexts (HTTPS/localhost)
 * and non-secure HTTP LAN contexts (where crypto.randomUUID may be undefined on iOS Safari).
 */
export function safeUuid(): string {
  const g = typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }) : undefined;
  if (g?.crypto?.randomUUID) {
    return g.crypto.randomUUID();
  }
  if (g?.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    g.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
