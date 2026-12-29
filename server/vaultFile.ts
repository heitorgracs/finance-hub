/**
 * The encrypted file of the database, and nothing else: bytes in, bytes out.
 *
 * A random key encrypts the data (AES-256-GCM). The password never encrypts it directly: it opens
 * a sealed copy of that key, and so does the recovery code. Each guess costs scrypt with 128 MB
 * of memory, which is what makes a stolen file slow to attack.
 */
import { createCipheriv, createDecipheriv, randomBytes, randomInt, scrypt } from 'node:crypto';

const MAGIC = Buffer.from('FINANCEHUB-COFRE-1\n');
const KDF = { N: 2 ** 17, r: 8, p: 1 };
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const MIN_PASSWORD = 10;

interface SealedKey {
  salt: string;
  N: number;
  r: number;
  p: number;
  /** iv, tag and the encrypted key. */
  box: string;
}
export interface VaultHeader {
  id: string;
  password: SealedKey;
  recovery: SealedKey;
}

/** In pieces: the database may have hundreds of megabytes, and each copy of it takes time. */
function sealParts(key: Buffer, data: Uint8Array, bound: string): Buffer[] {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(bound));
  const body = [cipher.update(data), cipher.final()];
  return [iv, cipher.getAuthTag(), ...body];
}
const seal = (key: Buffer, data: Uint8Array, bound: string): Buffer => Buffer.concat(sealParts(key, data, bound));

/** Null when the key is wrong or a single byte was changed. */
function unseal(key: Buffer, box: Buffer, bound: string): Buffer | null {
  if (box.length < IV_BYTES + TAG_BYTES) return null;
  const cipher = createDecipheriv('aes-256-gcm', key, box.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(bound));
  cipher.setAuthTag(box.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  try {
    const data = cipher.update(box.subarray(IV_BYTES + TAG_BYTES));
    // Only checks: this kind of cipher has nothing left to give at the end
    cipher.final();
    return data;
  } catch {
    return null;
  }
}

const derive = (secret: string, salt: Buffer, { N, r, p }: { N: number; r: number; p: number }): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(secret.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key)))
  );

export async function sealKey(dataKey: Buffer, secret: string, id: string): Promise<SealedKey> {
  const salt = randomBytes(16);
  const key = await derive(secret, salt, KDF);
  const box = seal(key, dataKey, id).toString('base64');
  key.fill(0);
  return { salt: salt.toString('base64'), ...KDF, box };
}

export async function openKey(sealed: SealedKey, secret: string, id: string): Promise<Buffer | null> {
  // The numbers come from a file: absurd ones would only freeze the computer
  if (sealed.N > 2 ** 20 || sealed.r > 16 || sealed.p > 4) return null;
  const key = await derive(secret, Buffer.from(sealed.salt, 'base64'), sealed);
  const dataKey = unseal(key, Buffer.from(sealed.box, 'base64'), id);
  key.fill(0);
  return dataKey;
}

/** The file in pieces, in order. Joining them would only copy them once more. */
export function packVault(header: VaultHeader, dataKey: Buffer, data: Uint8Array): Buffer[] {
  const head = Buffer.from(JSON.stringify(header));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(head.length);
  return [MAGIC, size, head, ...sealParts(dataKey, data, header.id)];
}

function split(file: Buffer): { header: VaultHeader; box: Buffer } {
  const start = MAGIC.length + 4;
  try {
    if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error();
    const end = start + file.readUInt32BE(MAGIC.length);
    return { header: JSON.parse(file.subarray(start, end).toString()) as VaultHeader, box: file.subarray(end) };
  } catch {
    throw new Error('O arquivo do banco está danificado ou não é do Finance Hub.');
  }
}

export const isVault = (file: Buffer): boolean => file.subarray(0, MAGIC.length).equals(MAGIC);
export const readVaultHeader = (file: Buffer): VaultHeader => split(file).header;

export function unpackVault(file: Buffer, dataKey: Buffer): Buffer {
  const { header, box } = split(file);
  const data = unseal(dataKey, box, header.id);
  if (!data) throw new Error('O arquivo do banco está danificado: ele não corresponde à sua chave.');
  return data;
}

/** The same data under a new password. The data itself is not touched. */
export function withHeader(file: Buffer, header: VaultHeader): Buffer {
  const { box } = split(file);
  const head = Buffer.from(JSON.stringify(header));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(head.length);
  return Buffer.concat([MAGIC, size, head, box]);
}

/** Without the letters and numbers people mix up when they copy by hand. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** 28 random characters: far more than anyone can guess, so losing the password is not the end. */
export function createRecoveryCode(): string {
  const text = Array.from({ length: 28 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return text.match(/.{4}/g)!.join('-');
}
export const cleanRecoveryCode = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

const COMMON = /^(.)\1+$|^(?:0?123456789\d*|9876543210?|qwerty\w*|senha\w{0,6}|password\w{0,4}|financehub\w{0,4})$/i;

/** What is wrong with a password, in words for the user. Null when it can be used. */
export function getPasswordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || [...password].length < MIN_PASSWORD) return `Use pelo menos ${MIN_PASSWORD} caracteres.`;
  if (password.length > 256) return 'Use até 256 caracteres.';
  if (COMMON.test(password.replace(/\s/g, ''))) return 'Essa senha é fácil de adivinhar. Uma frase com quatro palavras funciona bem.';
  return null;
}
