import { db } from '../config/firebase';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs,
  onSnapshot, serverTimestamp, collection, runTransaction,
} from 'firebase/firestore';

export const QUEST_PRESETS = [
  { label: 'Commuter',      value: 12,  sub: '1 book per month' },
  { label: 'Road Tripper',  value: 24,  sub: '2 books per month' },
  { label: 'Cross-Country', value: 52,  sub: '1 book per week' },
  { label: 'Navigator',     value: 100, sub: 'Nearly 2 per week' },
];

// ── Pure stat computation ─────────────────────────────────────────────────────
export function computeQuestStats(booksReadThisYear, goal) {
  if (!goal) return null;
  const now       = new Date();
  const year      = now.getFullYear();
  const yearStart = new Date(year, 0, 1).getTime();
  const yearEnd   = new Date(year, 11, 31, 23, 59, 59).getTime();
  const yearPct   = (now.getTime() - yearStart) / (yearEnd - yearStart);
  const expected  = goal * yearPct;
  const diff      = booksReadThisYear - expected;

  let status, statusEmoji;
  if (booksReadThisYear >= goal) {
    status = 'Quest complete!';             statusEmoji = '🏆';
  } else if (diff >= 3) {
    status = 'Ahead of pace!';             statusEmoji = '🔥';
  } else if (diff <= -3) {
    status = 'Behind — but you\'ll catch up!'; statusEmoji = '💪';
  } else {
    status = 'On track!';                  statusEmoji = '📚';
  }

  const pct       = Math.min(100, Math.round((booksReadThisYear / goal) * 100));
  const remaining = Math.max(0, goal - booksReadThisYear);

  return { pct, remaining, status, statusEmoji, booksReadThisYear, goal, year };
}

// ── Firestore CRUD ────────────────────────────────────────────────────────────
const goalRef     = (userId) => doc(db, 'users', userId, 'readingGoals', 'current');
const nextGoalRef = (userId) => doc(db, 'users', userId, 'readingGoals', 'next');

export function subscribeToReadingGoal(userId, callback) {
  return onSnapshot(
    goalRef(userId),
    snap => callback(snap.exists() ? snap.data() : null),
    err => console.error('[readingQuest] goal:', err),
  );
}

export function subscribeToNextGoal(userId, callback) {
  return onSnapshot(
    nextGoalRef(userId),
    snap => callback(snap.exists() ? snap.data() : null),
    err => console.error('[readingQuest] nextGoal:', err),
  );
}

export async function setReadingGoal(userId, goal) {
  await setDoc(goalRef(userId), {
    goal,
    year:      new Date().getFullYear(),
    startedAt: serverTimestamp(),
  });
}

export async function updateReadingGoalValue(userId, goal) {
  await updateDoc(goalRef(userId), { goal });
}

// Upsert current goal — works whether the doc exists or not.
export async function setCurrentGoal(userId, goal) {
  await setDoc(goalRef(userId), {
    goal,
    year:      new Date().getFullYear(),
    startedAt: serverTimestamp(),
  });
}

export async function setNextYearGoal(userId, goal) {
  const nextYear = new Date().getFullYear() + 1;
  await setDoc(nextGoalRef(userId), { goal, year: nextYear, setAt: serverTimestamp() });
}

export async function clearNextYearGoal(userId) {
  await deleteDoc(nextGoalRef(userId));
}

// Safe year rollover: archives the old year, adopts readingGoals/next if it exists
// (else carries over the same goal), then deletes next.
// Uses a transaction with an internal year re-check so it is safe to call from both
// App.jsx (on login) and Profile.jsx (on first goal snapshot) without double-archiving.
export async function rolloverYear(userId) {
  const thisYear = new Date().getFullYear();

  // Quick pre-check to skip the transaction cost when nothing needs doing.
  const currentSnap = await getDoc(goalRef(userId));
  if (!currentSnap.exists() || currentSnap.data().year >= thisYear) return;

  const booksRead = await countBooksForYear(userId, currentSnap.data().year);

  await runTransaction(db, async (tx) => {
    const current = await tx.get(goalRef(userId));
    if (!current.exists() || current.data().year >= thisYear) return; // already done

    const data     = current.data();
    const nextSnap = await tx.get(nextGoalRef(userId));
    const nextData = nextSnap.exists() ? nextSnap.data() : null;
    const pct      = data.goal > 0 ? Math.round((booksRead / data.goal) * 100) : 0;

    tx.set(doc(db, 'users', userId, 'readingQuestHistory', String(data.year)), {
      year:            data.year,
      goal:            data.goal,
      booksRead,
      percentComplete: pct,
      completed:       booksRead >= data.goal,
      archivedAt:      serverTimestamp(),
    });
    tx.set(goalRef(userId), {
      goal:      nextData?.goal ?? data.goal,
      year:      thisYear,
      startedAt: serverTimestamp(),
    });
    if (nextData) tx.delete(nextGoalRef(userId));
  });
}

export function subscribeToQuestHistory(userId, callback) {
  return onSnapshot(
    collection(db, 'users', userId, 'readingQuestHistory'),
    snap => callback(snap.docs.map(d => d.data()).sort((a, b) => b.year - a.year)),
    err => console.error('[readingQuest] history:', err),
  );
}

// How many booksRead docs were finished in a specific year
export async function countBooksForYear(userId, year) {
  const snap = await getDocs(collection(db, 'users', userId, 'booksRead'));
  return snap.docs.filter(d => d.data().finishedYear === year).length;
}
