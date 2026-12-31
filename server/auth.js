import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCb);

export const newToken = () => randomBytes(24).toString('base64url');
export const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');
export const newId = () => randomUUID();

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
/** A number password for a show's greenroom screen. The same number on the same show always gives the same hash, so one look finds whose it is. */
export const hashPin = async (showId, pin) => (await scrypt(pin, 'pin:' + showId, 32)).toString('hex');
export async function checkPassword(pw, stored) {
  const [salt, key] = stored.split(':').map((h) => Buffer.from(h, 'hex'));
  return timingSafeEqual(await scrypt(pw, salt, 64), key);
}
