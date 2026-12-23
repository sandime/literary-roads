import { ADMIN_UID } from './newsletterAdmin';
import { db } from '../config/firebase';
import { doc, getDoc, setDoc, collection, getDocs } from 'firebase/firestore';

function windowYear(now) {
  const m = now.getMonth(), d = now.getDate();
  if (m === 11 && d === 31) return now.getFullYear();
  if (m === 0) return now.getFullYear() - 1;
  return null;
}

/** True if the user may open the YiR for the current year. Admin: always. */
export function isYirOpen(uid, now = new Date()) {
  if (uid === ADMIN_UID) return true;
  return windowYear(now) !== null;
}

/**
 * Which year to show. Admin falls back to current calendar year when outside
 * the Dec 31 / Jan window so testing works year-round.
 */
export function getYirYear(uid, now = new Date()) {
  if (uid === ADMIN_UID) return windowYear(now) ?? now.getFullYear();
  return windowYear(now);
}

export async function readYirSnapshot(uid, year) {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'yearInReview', String(year)));
    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn('[YiR] snapshot read failed:', e.message);
    return null;
  }
}

export async function writeYirSnapshot(uid, year, data) {
  await setDoc(doc(db, 'users', uid, 'yearInReview', String(year)), {
    ...data,
    version: 1,
    savedAt: new Date().toISOString(),
  });
}

export async function listYirYears(uid) {
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'yearInReview'));
    return snap.docs
      .map(d => ({ year: Number(d.id), logged: d.data().books?.logged ?? 0 }))
      .filter(r => !isNaN(r.year) && r.year > 2000)
      .sort((a, b) => b.year - a.year);
  } catch (e) {
    console.warn('[YiR] listYirYears:', e.message);
    return [];
  }
}
