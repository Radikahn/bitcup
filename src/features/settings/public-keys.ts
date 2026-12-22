/**
 * Checks on pasted keys. A private key must never leave the form it was pasted into,
 * so detection is deliberately broad.
 */
const PRIVATE_MARKERS = [
  /PRIVATE KEY/i, // PEM, OpenSSH, PKCS#8 and "BEGIN PGP PRIVATE KEY BLOCK"
  /SECRET KEY BLOCK/i,
  /PuTTY-User-Key-File/i,
  /b3BlbnNzaC1rZXktdjE/, // "openssh-key-v1" in base64: a private key body pasted without its header
];

export const isPrivateKey = (text: string) => PRIVATE_MARKERS.some((marker) => marker.test(text));

export const PRIVATE_KEY_WARNING = {
  title: "That's a private key",
  message:
    'BitCup discarded it. Nothing was sent or saved. Paste the public key instead, usually the file ending in .pub. If the private key has been shared anywhere, replace it.',
};

const SSH_TYPES = ['ssh-ed25519', 'ssh-rsa', 'ssh-dss', 'ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521', 'sk-ssh-ed25519@openssh.com', 'sk-ecdsa-sha2-nistp256@openssh.com'];

/** The decoded key data, or null when the text isn't one OpenSSH public key. */
function sshBlob(text: string): Uint8Array | null {
  const [type, data] = text.trim().split(/[ \t]+/);
  if (/[\r\n]/.test(text.trim()) || !SSH_TYPES.includes(type) || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    // The data starts by naming its own type, which catches truncated or mixed-up pastes.
    const length = new DataView(bytes.buffer).getUint32(0);
    return String.fromCharCode(...bytes.slice(4, 4 + length)) === type ? bytes : null;
  } catch {
    return null;
  }
}

/** Why the text can't be used as a public key, or null when it can. */
export function publicKeyProblem(text: string, kind: 'ssh' | 'gpg'): string | null {
  const key = text.trim();
  if (isPrivateKey(key)) return PRIVATE_KEY_WARNING.title;
  if (!key) return 'Paste a public key.';
  if (kind === 'ssh') return sshBlob(key) ? null : "This isn't an SSH public key. It should be one line starting with ssh-ed25519, ssh-rsa or ecdsa-sha2.";
  return /^-----BEGIN PGP PUBLIC KEY BLOCK-----[\s\S]+-----END PGP PUBLIC KEY BLOCK-----$/.test(key)
    ? null
    : "This isn't a GPG public key. It should start with -----BEGIN PGP PUBLIC KEY BLOCK-----.";
}

/** As `ssh-keygen -l` shows it. Deploy keys come without one. */
export function sshFingerprint(text: string): string {
  const blob = sshBlob(text);
  return blob ? `SHA256:${btoa(String.fromCharCode(...sha256(blob))).replace(/=+$/, '')}` : '';
}

// Written out because it's twenty lines, synchronous and only used to display fingerprints.
const PRIMES = Array.from({ length: 311 }, (_, n) => n + 2).filter((n, _, all) => all.every((d) => d >= n || n % d !== 0));
const fraction = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
const rotate = (x: number, by: number) => (x >>> by) | (x << (32 - by));

export function sha256(data: Uint8Array): Uint8Array {
  const state = PRIMES.slice(0, 8).map((p) => fraction(Math.sqrt(p)));
  const constants = PRIMES.map((p) => fraction(Math.cbrt(p)));
  const block = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  block.set(data);
  block[data.length] = 0x80;
  const view = new DataView(block.buffer);
  view.setUint32(block.length - 4, data.length * 8);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < block.length; offset += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = view.getUint32(offset + i * 4);
      else {
        const x = w[i - 15];
        const y = w[i - 2];
        w[i] = w[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + w[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
      }
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + constants[i] + w[i]) >>> 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) >>> 0, c, b, a, (t1 + t2) >>> 0];
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => (state[i] = (state[i] + v) >>> 0));
  }
  const out = new Uint8Array(32);
  state.forEach((v, i) => new DataView(out.buffer).setUint32(i * 4, v));
  return out;
}
