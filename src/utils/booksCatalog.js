// Shared books collection utilities.
// Any feature that needs a book doc (Book Log, Read Next, Postcard, By Setting)
// should call getOrCreateBook() rather than writing directly — keeps creation
// consistent across entry points.
//
// NOTE: This does NOT auto-tag settings. The one-time seed script
// (scripts/seed-book-settings.mjs) handles enrichment for existing books.
// A Cloud Function trigger for new books can be added later once there is
// real traffic to justify it — see that script for the enrichment logic.

import { db } from '../config/firebase';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, limit, serverTimestamp } from 'firebase/firestore';

const GB_KEY = import.meta.env.VITE_GOOGLE_PLACES_API_KEY || '';

// Stable doc ID for books that have no Google Books ID (Open Library, manual, SwapMeet paths).
export function titleAuthorSlug(title = '', author = '') {
  return [title, author]
    .filter(Boolean)
    .join('_')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100);
}

// Fetch cover URL for a book from Open Library (primary) or Google Books (fallback).
// Returns a URL string or null. Does NOT write to Firestore — caller handles persistence.
export async function fetchBookCover(book) {
  const title  = book.title || '';
  const author = (book.authors || [])[0] || book.author || '';
  const q      = [title, author].filter(Boolean).join(' ');

  // Open Library — no rate limiting, no key needed
  try {
    const res = await fetch(
      `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${encodeURIComponent(author)}&limit=5&fields=cover_i`
    );
    if (res.ok) {
      const data = await res.json();
      const coverId = (data.docs || []).find(d => d.cover_i)?.cover_i;
      if (coverId) return `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`;
    }
  } catch {}

  // Google Books fallback — use API key to avoid rate limiting
  try {
    const key = GB_KEY ? `&key=${GB_KEY}` : '';
    const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3${key}`);
    if (res.ok) {
      const data = await res.json();
      for (const item of (data.items || [])) {
        const thumb = item.volumeInfo?.imageLinks?.thumbnail?.replace('http:', 'https:');
        if (thumb) return thumb;
      }
    }
  } catch {}

  return null;
}

// Check which library shelves a book already occupies.
// Returns { inBookLog, onReadNext, onSetAside, bookLogEntry, bookLogDocId }.
export async function checkBookOnShelves(uid, book) {
  const rawId  = (book.id || '').replace(/\//g, '_');
  const author = book.author || (Array.isArray(book.authors) ? book.authors[0] : '') || '';
  const slug   = titleAuthorSlug(book.title || '', author);
  const [brSnap, rnIdSnap, rnGBSnap, rnTASnap, saIdSnap, saSlugSnap] = await Promise.all([
    rawId    ? getDoc(doc(db, 'users', uid, 'booksRead',       rawId)) : Promise.resolve(null),
    rawId    ? getDoc(doc(db, 'users', uid, 'libraryReadNext', rawId)) : Promise.resolve(null),
    book.id  ? getDocs(query(collection(db, 'users', uid, 'libraryReadNext'), where('googleBooksId',   '==', book.id), limit(1))) : Promise.resolve(null),
    slug     ? getDocs(query(collection(db, 'users', uid, 'libraryReadNext'), where('titleAuthorSlug', '==', slug),    limit(1))) : Promise.resolve(null),
    rawId    ? getDoc(doc(db, 'users', uid, 'librarySetAside', rawId)) : Promise.resolve(null),
    slug     ? getDoc(doc(db, 'users', uid, 'librarySetAside', slug))  : Promise.resolve(null),
  ]);
  const inBookLog  = !!brSnap?.exists();
  const onReadNext = !!rnIdSnap?.exists() || (rnGBSnap && !rnGBSnap.empty) || (rnTASnap && !rnTASnap.empty);
  const onSetAside = !!saIdSnap?.exists() || !!saSlugSnap?.exists();
  const brData     = inBookLog ? brSnap.data() : null;
  return {
    inBookLog,
    onReadNext,
    onSetAside,
    bookLogDocId: inBookLog ? brSnap.id : null,
    bookLogEntry: brData
      ? { finishedMonth: brData.finishedMonth || '', finishedYear: brData.finishedYear || '' }
      : null,
  };
}

// Remove a book from librarySetAside (both rawId and slug variants) before moving to Read Next.
export async function removeFromSetAside(uid, book) {
  const rawId  = (book.id || '').replace(/\//g, '_');
  const author = book.author || (Array.isArray(book.authors) ? book.authors[0] : '') || '';
  const slug   = titleAuthorSlug(book.title || '', author);
  await Promise.all([
    rawId             ? deleteDoc(doc(db, 'users', uid, 'librarySetAside', rawId)).catch(() => {}) : Promise.resolve(),
    slug && slug !== rawId ? deleteDoc(doc(db, 'users', uid, 'librarySetAside', slug)).catch(() => {}) : Promise.resolve(),
  ]);
}

// Create a bare-bones book doc if one doesn't exist yet.
// bookData: { id?, title, authors[]|author, description?, coverUrl?, coverURL?, categories?, pageCount? }
// Uses bookData.id (Google Books volume ID) when present; falls back to titleAuthorSlug.
export async function getOrCreateBook(bookData) {
  // Sanitize ID — OL keys contain slashes (/works/OL123W) which are illegal in Firestore doc IDs
  const rawId = (bookData.id || '').toString().trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const id = rawId
    || titleAuthorSlug(
        bookData.title,
        Array.isArray(bookData.authors) ? bookData.authors[0] : (bookData.author || '')
       );
  if (!id) return null;

  const ref = doc(db, 'books', id);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const existing = snap.data();
    const patches = {};
    if (!existing.pageCount    && bookData.pageCount)    patches.pageCount    = bookData.pageCount;
    if (!existing.publishedYear && bookData.publishedYear) patches.publishedYear = bookData.publishedYear;
    if (Object.keys(patches).length) {
      await updateDoc(ref, patches);
      return { id: snap.id, ...existing, ...patches };
    }
    return { id: snap.id, ...existing };
  }

  const authors = Array.isArray(bookData.authors)
    ? bookData.authors
    : [(bookData.author || bookData.authors || '')].filter(Boolean);

  const bookDoc = {
    title:             bookData.title        || '',
    authors,
    description:       bookData.description  || '',
    coverUrl:          bookData.coverUrl || bookData.coverURL || '',
    pageCount:         bookData.pageCount    || null,
    publishedYear:     bookData.publishedYear || null,
    categories:        bookData.categories   || [],
    settings:          [],
    moods:             [],
    enrichmentVersion: 0,
    lastEnrichedAt:    null,
    createdAt:         serverTimestamp(),
  };
  await setDoc(ref, bookDoc);
  return { id, ...bookDoc };
}

// Query all books that have at least one high-confidence setting for a given state.
export async function getBooksForState(stateName) {
  const snap = await getDocs(
    query(collection(db, 'books'),
      where('stateIndex', 'array-contains', stateName.toLowerCase()))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// Query books by settings.type for the "Beyond the map" panel.
export async function getBooksForSettingType(types) {
  const snap = await getDocs(
    query(collection(db, 'books'),
      where('settingTypes', 'array-contains-any', types))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// Get all books that have settings (for the map — used to build state count index).
export async function getAllBooksWithSettings() {
  const snap = await getDocs(
    query(collection(db, 'books'), where('stateIndex', '!=', null))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
