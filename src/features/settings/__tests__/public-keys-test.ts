import { createHash } from 'crypto';

import { isPrivateKey, publicKeyProblem, sha256, sshFingerprint } from '../public-keys';

// Generated for this test and thrown away. The fingerprint is what `ssh-keygen -l` printed.
const PUBLIC = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIP4FeXnSe9MaeQR7GNI+L0AtvIiYfWsjZqRjLjGL7DEl test@example';

test('recognises private keys in every common format', () => {
  for (const text of [
    '-----BEGIN OPENSSH PRIVATE KEY-----\nb3Blbn\n-----END OPENSSH PRIVATE KEY-----',
    '-----BEGIN RSA PRIVATE KEY-----',
    '-----BEGIN ENCRYPTED PRIVATE KEY-----',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----',
    'PuTTY-User-Key-File-3: ssh-ed25519',
    'b3BlbnNzaC1rZXktdjEAAAAA', // body without the header
  ]) {
    expect(isPrivateKey(text)).toBe(true);
    expect(publicKeyProblem(text, 'ssh')).toBeTruthy();
    expect(publicKeyProblem(text, 'gpg')).toBeTruthy();
  }
  expect(isPrivateKey(PUBLIC)).toBe(false);
});

test('accepts only a single well-formed public key', () => {
  expect(publicKeyProblem(`  ${PUBLIC}\n`, 'ssh')).toBeNull();
  for (const bad of ['', 'hello', 'ssh-ed25519 nonsense', PUBLIC.replace('ssh-ed25519', 'ssh-rsa'), `${PUBLIC}\n${PUBLIC}`]) {
    expect(publicKeyProblem(bad, 'ssh')).toBeTruthy();
  }
  expect(publicKeyProblem('-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nxjME\n-----END PGP PUBLIC KEY BLOCK-----', 'gpg')).toBeNull();
  expect(publicKeyProblem(PUBLIC, 'gpg')).toBeTruthy();
});

test('fingerprints match OpenSSH', () => {
  expect(sshFingerprint(PUBLIC)).toBe('SHA256:JJ9Njb8jeiMhxZMv+MI0si6hebhDM7qQKqur7OD0aRI');
  const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  expect(hex(sha256(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(hex(sha256(new Uint8Array(200)))).toBe(createHash('sha256').update(new Uint8Array(200)).digest('hex'));
});
