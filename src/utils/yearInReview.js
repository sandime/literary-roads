/**
 * Year in Review — data layer.
 * computeYearInReview(uid, year) → plain object with one key per card.
 * No UI, no side effects, no writes.
 */

import { db } from '../config/firebase';
import { getAuth } from 'firebase/auth';
import {
  collection, doc, getDoc, getDocs,
  query, where, Timestamp,
} from 'firebase/firestore';

// ── Year range helpers (local time) ──────────────────────────────────────────

const yrStart = (y) => Timestamp.fromDate(new Date(y,     0, 1, 0, 0, 0, 0));
const yrEnd   = (y) => Timestamp.fromDate(new Date(y + 1, 0, 1, 0, 0, 0, 0));

const tsRange = (field, year) => [
  where(field, '>=', yrStart(year)),
  where(field, '<',  yrEnd(year)),
];

// ── Sanitize a Firestore doc ID (matches booksCatalog getOrCreateBook) ────────
// OL IDs like "/works/OL45793279W" contain slashes that Firestore reads as
// path segments; replace all non-alphanumeric chars before using as a doc path.
const sanitizeId = (id) =>
  (id ?? '').toString().trim().replace(/[^a-zA-Z0-9_-]/g, '_');

// ── Strip country suffix from place/city names ────────────────────────────────
const stripCountry = (s) =>
  (s ?? '').replace(/,\s*(United States|USA|US)\b/gi, '').trim();

// ── Firestore fetch helpers ───────────────────────────────────────────────────

async function fetchSub(uid, sub, ...constraints) {
  try {
    const ref = collection(db, 'users', uid, sub);
    const snap = await getDocs(
      constraints.length ? query(ref, ...constraints) : ref,
    );
    return snap.docs.map(d => ({ _id: d.id, ...d.data() }));
  } catch (err) {
    console.warn(`[YiR] skipping ${sub} — ${err.code ?? err.message}`);
    return [];
  }
}

async function fetchDoc(...args) {
  try {
    return await getDoc(doc(db, ...args));
  } catch (err) {
    console.warn(`[YiR] skipping doc ${args.join('/')} — ${err.code ?? err.message}`);
    return { exists: () => false };
  }
}

// ── Month name → 1-12 ────────────────────────────────────────────────────────
const MONTH_IDX = {
  January:1,February:2,March:3,April:4,May:5,June:6,
  July:7,August:8,September:9,October:10,November:11,December:12,
  Jan:1,Feb:2,Mar:3,Apr:4,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12,
};

// ── Stat helpers ──────────────────────────────────────────────────────────────

function topEntry(map) {
  const entries = Object.entries(map);
  if (!entries.length) return null;
  return entries.sort(([, a], [, b]) => b - a)[0][0];
}

function topN(map, n) {
  return Object.entries(map)
    .sort(([, a], [, b]) => b - a)
    .slice(0, n)
    .map(([key, count]) => ({ key, count }));
}

// ── Main function ─────────────────────────────────────────────────────────────

export async function computeYearInReview(uid, year) {

  const auth = getAuth();
  if (!auth.currentUser) {
    throw new Error('[YiR] Not signed in — log into the app first, then run __yir()');
  }

  const [
    userSnap,
    booksRead,
    readNext,
    recs,
    postcards,
    setAside,
    authors,
    enrollments,
    checkIns,
    routes,
    swapMeets,
    questHistSnap,
    goalCurrentSnap,
    goalNextSnap,
  ] = await Promise.all([
    fetchDoc('users', uid),
    fetchSub(uid, 'booksRead',         where('finishedYear', '==', year)),
    fetchSub(uid, 'libraryReadNext',   ...tsRange('date',         year)),
    fetchSub(uid, 'libraryRecs',       ...tsRange('date',         year)),
    fetchSub(uid, 'libraryPostcards',  ...tsRange('createdAt',    year)),
    fetchSub(uid, 'librarySetAside',   ...tsRange('addedAt',      year)),
    fetchSub(uid, 'discoveredAuthors', ...tsRange('discoveredDate', year)),
    fetchSub(uid, 'salonEnrollments',  ...tsRange('enrolledAt',   year)),
    fetchSub(uid, 'checkInHistory',    ...tsRange('checkedInAt',  year)),
    fetchSub(uid, 'savedRoutes',       ...tsRange('createdAt',    year)),
    fetchSub(uid, 'swapMeetHistory',   ...tsRange('joinedAt',     year)),
    fetchDoc('users', uid, 'readingQuestHistory', String(year)),
    fetchDoc('users', uid, 'readingGoals', 'current'),
    fetchDoc('users', uid, 'readingGoals', 'next'),
  ]);

  const userData    = userSnap.exists()        ? userSnap.data()        : {};
  const questHist   = questHistSnap.exists()   ? questHistSnap.data()   : null;
  const goalCurrent = goalCurrentSnap.exists() ? goalCurrentSnap.data() : null;
  const goalNext    = goalNextSnap.exists()    ? goalNextSnap.data()    : null;

  // ── Dependent fetch: salon book titles (card 9) ───────────────────────────
  // Lookup order: live salon/{id} → salonHistory/{id} → salonPeriods/{id}
  // → bookTitle/bookAuthor on the enrollment doc itself.
  // Enrollment always counts toward joined; only included in books[] if a title exists.
  const salonSnaps = await Promise.all(
    enrollments.map(e => fetchDoc('salon', e._id)),
  );
  // For any missing from the live collection, try archive collections.
  const archiveSnaps = await Promise.all(
    enrollments.map(async (e, i) => {
      if (salonSnaps[i].exists()) return null;
      const h = await fetchDoc('salonHistory', e._id);
      if (h.exists()) return h;
      const p = await fetchDoc('salonPeriods', e._id);
      return p.exists() ? p : null;
    }),
  );
  const salonBooks = salonSnaps.map((snap, i) => {
    const resolved = snap.exists() ? snap : archiveSnaps[i];
    if (resolved?.exists()) {
      const d = resolved.data();
      return { title: d.bookTitle || '', author: d.bookAuthor || '' };
    }
    const e = enrollments[i];
    return { title: e.bookTitle || null, author: e.bookAuthor || null };
  }).filter(b => b.title);

  const missedEnrollments = enrollments.filter((_, i) =>
    !salonSnaps[i].exists() && !archiveSnaps[i]?.exists() && !enrollments[i].bookTitle,
  );
  if (missedEnrollments.length) {
    console.warn('[YiR] no title found for enrollment IDs:', missedEnrollments.map(e => e._id));
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Card computations
  // ══════════════════════════════════════════════════════════════════════════

  // ── Card 1: opening ───────────────────────────────────────────────────────
  const opening = {
    avatarId:    userData.avatarId    ?? null,
    selectedCar: userData.selectedCar ?? 'convertible',
    displayName: auth.currentUser?.displayName || userData.displayName || 'Literary Traveler',
  };

  // ── Card 2: books logged vs. goal ─────────────────────────────────────────
  const logged  = booksRead.length;
  const rereads = booksRead.filter(b => b.isReread).length;
  const goal = questHist?.goal
    ?? (goalCurrent?.year === year ? goalCurrent.goal : null);
  const pct = questHist?.percentComplete
    ?? (goal ? Math.min(100, Math.round((logged / goal) * 100)) : null);
  // byMonth
  const byMonth = {1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0,10:0,11:0,12:0};
  booksRead.forEach(b => { const m = MONTH_IDX[b.finishedMonth]; if (m) byMonth[m]++; });

  // favorites (rating 5): rereads first, then most recent
  const toRef = b => ({
    title: b.bookTitle || '', author: b.bookAuthor || '', cover: b.bookCover || null,
    isReread: b.isReread || false, finishedMonth: b.finishedMonth || null, finishedYear: b.finishedYear || null,
  });
  const favItems = booksRead
    .filter(b => b.rating === 5)
    .sort((a, b) => {
      if (a.isReread && !b.isReread) return -1;
      if (!a.isReread && b.isReread) return 1;
      const ya = Number(a.finishedYear) || 0, yb = Number(b.finishedYear) || 0;
      if (yb !== ya) return yb - ya;
      return (MONTH_IDX[b.finishedMonth] || 0) - (MONTH_IDX[a.finishedMonth] || 0);
    })
    .map(toRef);

  // first and last: sort by year, month, then timestamp
  const datedBooks = [...booksRead]
    .filter(b => b.finishedMonth)
    .sort((a, b) => {
      const ya = Number(a.finishedYear) || 0, yb = Number(b.finishedYear) || 0;
      if (ya !== yb) return ya - yb;
      const ma = MONTH_IDX[a.finishedMonth] || 0, mb = MONTH_IDX[b.finishedMonth] || 0;
      if (ma !== mb) return ma - mb;
      return (a.timestamp?.toMillis?.() ?? 0) - (b.timestamp?.toMillis?.() ?? 0);
    });

  const books = {
    logged,
    rereads,
    goal,
    percentComplete: pct,
    completed: questHist?.completed ?? (goal != null ? logged >= goal : null),
    byMonth,
    favorites: { total: favItems.length, items: favItems },
    first: datedBooks.length >= 1 ? toRef(datedBooks[0]) : null,
    last:  datedBooks.length >= 2 ? toRef(datedBooks[datedBooks.length - 1]) : null,
  };

  // ── Card 3: rating breakdown ──────────────────────────────────────────────
  const ratingBuckets = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, unrated: 0 };
  booksRead.forEach(b => {
    const r = Number(b.rating);
    if (r >= 1 && r <= 5) ratingBuckets[r]++;
    else ratingBuckets.unrated++;
  });
  const ratedPairs = [1, 2, 3, 4, 5]
    .map(r => [r, ratingBuckets[r]])
    .filter(([, c]) => c > 0)
    .sort(([, a], [, b]) => b - a);
  const ratings = {
    ...ratingBuckets,
    mostCommonRating: ratedPairs.length > 0 ? ratedPairs[0][0] : null,
  };

  // ── Card 4 / card 5: vibe tags + format (rerereads excluded) ─────────────
  const nonReread = booksRead.filter(b => !b.isReread);
  const vibeMap   = {};
  nonReread.forEach(b => (b.vibeTags ?? []).forEach(t => {
    vibeMap[t] = (vibeMap[t] ?? 0) + 1;
  }));
  const fmtCount = {};
  booksRead.forEach(b => {
    const f = b.format ?? 'read';
    fmtCount[f] = (fmtCount[f] ?? 0) + 1;
  });
  const allTags = topN(vibeMap, 20);
  const vibes = {
    top3Tags:    allTags.slice(0, 3),
    topTags:     allTags.slice(0, 5),
    allTags,
    formatRead:  fmtCount.read  ?? 0,
    formatAudio: fmtCount.audio ?? 0,
  };

  // ── Card 5: book types ────────────────────────────────────────────────────
  // null/undefined bookType counted as "unknown" (not fiction)
  const typeCount = {};
  booksRead.forEach(b => {
    const t = b.bookType ?? 'unknown';
    typeCount[t] = (typeCount[t] ?? 0) + 1;
  });
  const bookTypes = {
    fiction:    typeCount.fiction    ?? 0,
    nonfiction: typeCount.nonfiction ?? 0,
    poetry:     typeCount.poetry     ?? 0,
    unknown:    typeCount.unknown    ?? 0,
  };

  // ── Card 6: discovery (rerereads excluded) ────────────────────────────────
  // Lowercase all foundAt keys for consistent labels
  const foundAtMap = {};
  nonReread.forEach(b => (b.foundAt ?? []).forEach(tag => {
    const key = (tag ?? '').toLowerCase().trim();
    if (key) foundAtMap[key] = (foundAtMap[key] ?? 0) + 1;
  }));
  const foundSourceMap = {};
  nonReread.forEach(b => {
    if (!b.foundSource || typeof b.foundSource !== 'object') return;
    Object.entries(b.foundSource).forEach(([cat, src]) => {
      if (!src) return;
      if (!foundSourceMap[cat]) foundSourceMap[cat] = {};
      foundSourceMap[cat][src] = (foundSourceMap[cat][src] ?? 0) + 1;
    });
  });
  const discovery = {
    foundAtCounts:     foundAtMap,
    topFoundAt:        topN(foundAtMap, 5),
    foundSourceCounts: foundSourceMap,
    coverageNote:      `of the ${nonReread.filter(b => (b.foundAt ?? []).length > 0).length} books you told us about`,
  };

  // ── Card 7: shelf activity ─────────────────────────────────────────────────
  const shelf = {
    readNextAdded:    readNext.length,
    recsMade:         recs.length,
    postcardsCreated: postcards.length,
    setAsideAdded:    setAside.length,
  };

  // ── Card 8: author discoveries ────────────────────────────────────────────
  const authorStateSet = new Set(authors.map(a => a.state).filter(Boolean));
  const sortedAuthors  = [...authors].sort((a, b) =>
    (b.discoveredDate?.toMillis?.() ?? 0) - (a.discoveredDate?.toMillis?.() ?? 0));
  const authorsCard = {
    discovered:     authors.length,
    uniqueStates:   authorStateSet.size,
    stateList:      [...authorStateSet].sort(),
    addedToLibrary: authors.filter(a => a.addedToLibrary).length,
    topAuthors:     sortedAuthors.slice(0, 3).map(a => ({ name: a.name || '', state: a.state || '' })).filter(a => a.name),
    allAuthors:     sortedAuthors.map(a => ({ name: a.name || '', state: a.state || '' })).filter(a => a.name),
  };

  // ── Card 9: salon ──────────────────────────────────────────────────────────
  const salon = {
    joined:   enrollments.length,
    reviewed: enrollments.filter(e => e.hasReviewed).length,
    books:    salonBooks,
  };

  // ── Card 10: check-ins ("parked") ─────────────────────────────────────────
  const placeTypeMap = {};
  const placeFreq    = {};
  const carFreq      = {};
  const cityFreq     = {};
  const distinctIds  = new Set();

  checkIns.forEach(c => {
    const t = c.locationType ?? 'bookstore';
    placeTypeMap[t] = (placeTypeMap[t] ?? 0) + 1;

    const name = stripCountry(c.locationName);
    if (name) {
      placeFreq[name] = (placeFreq[name] ?? 0) + 1;
      distinctIds.add(c.locationId ?? name);
    }
    if (c.carUsed) carFreq[c.carUsed] = (carFreq[c.carUsed] ?? 0) + 1;

    const city = stripCountry(c.city);
    if (city) cityFreq[city] = (cityFreq[city] ?? 0) + 1;
  });

  const allPlaces    = Object.entries(placeFreq).sort(([,a],[,b]) => b - a).map(([key,count]) => ({ key, count }));
  const topPlaces    = allPlaces.slice(0, 3);
  const checkInsCard = {
    totalParkings:    checkIns.length,
    distinctSpots:    distinctIds.size,
    byType:           placeTypeMap,
    topPlaces,
    allPlaces,
    mostVisitedPlace: topPlaces[0]?.key   ?? null,
    mostVisitedCount: topPlaces[0]?.count ?? 0,
    mostCommonType:   topEntry(placeTypeMap),
    mostUsedCar:      topEntry(carFreq),
    carBreakdown:     carFreq,
    topCity:          topEntry(cityFreq),
  };

  // ── Card 11: states (check-ins only) ──────────────────────────────────────
  const stateSet = new Set(checkIns.map(c => c.state).filter(s => s?.length === 2));
  const states = {
    visited: [...stateSet].sort(),
    count:   stateSet.size,
  };

  // ── Card 12: routes planned (biggest by stop count) ───────────────────────
  let biggest = null;
  let biggestStops = -1;
  routes.forEach(r => {
    const stops = (r.bookstoreCount ?? 0) + (r.cafeCount ?? 0) + (r.landmarkCount ?? 0);
    if (stops > biggestStops) {
      biggestStops = stops;
      biggest = {
        routeName:      stripCountry(r.routeName ?? ''),
        startCity:      stripCountry(r.startCity ?? ''),
        endCity:        stripCountry(r.endCity   ?? ''),
        stopCount:      stops,
        bookstoreCount: r.bookstoreCount ?? 0,
        cafeCount:      r.cafeCount      ?? 0,
        landmarkCount:  r.landmarkCount  ?? 0,
      };
    }
  });
  const routesCard = {
    planned:   routes.length,
    biggest:   biggestStops >= 0 ? biggest : null,
    allRoutes: routes.map(r => ({
      routeName:      stripCountry(r.routeName ?? ''),
      startCity:      stripCountry(r.startCity ?? ''),
      endCity:        stripCountry(r.endCity   ?? ''),
      stopCount:      (r.bookstoreCount ?? 0) + (r.cafeCount ?? 0) + (r.landmarkCount ?? 0),
      bookstoreCount: r.bookstoreCount ?? 0,
      cafeCount:      r.cafeCount      ?? 0,
      landmarkCount:  r.landmarkCount  ?? 0,
    })),
  };

  // ── Card 13: community ─────────────────────────────────────────────────────
  const community = {
    swapMeets: swapMeets.length,
    meets: swapMeets.map(m => ({
      hostCity:  stripCountry(m.hostCity  ?? ''),
      hostState: m.hostState ?? '',
      theme:     m.theme     ?? null,
      openAt:    m.openAt?.toDate?.().toISOString() ?? null,
    })),
  };

  // ── Card 14: closing + next-year goal ─────────────────────────────────────
  // Before rollover: goalNext holds the explicitly-set next-year goal.
  // After rollover: goalNext is gone; the goal now lives in goalCurrent (year === year+1).
  const closing = {
    nextYear:     year + 1,
    nextYearGoal: goalNext?.year === year + 1
      ? goalNext.goal
      : (goalCurrent?.year === year + 1 ? goalCurrent.goal : null),
  };

  return {
    uid,
    year,
    generatedAt: new Date().toISOString(),
    opening,
    books,
    ratings,
    vibes,
    bookTypes,
    discovery,
    shelf,
    authors: authorsCard,
    salon,
    checkIns: checkInsCard,
    states,
    routes: routesCard,
    community,
    closing,
  };
}
