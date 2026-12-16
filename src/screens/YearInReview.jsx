import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { computeYearInReview } from '../utils/yearInReview';
import { getYirYear, readYirSnapshot, writeYirSnapshot } from '../utils/yirWindow';
import { ADMIN_UID } from '../utils/newsletterAdmin';
import { CAR_TYPES } from '../utils/carCheckIns';
import { QUEST_PRESETS, setNextYearGoal, setCurrentGoal } from '../utils/readingQuest';

// ── Palette ───────────────────────────────────────────────────────────────────
const C = { bg:'#0d1124', cyan:'#4DE3DA', pink:'#F03A8E', orange:'#F58128', cream:'#F5EBD6' };
const MUT = '#c8d8d8';
const BG  = 'radial-gradient(ellipse at 20% 90%,rgba(77,227,218,.16),transparent 60%),#0d1124';
const D   = '"Bungee", system-ui, sans-serif';
const B   = '"Special Elite", Georgia, serif';

// ── Style helpers ─────────────────────────────────────────────────────────────
const lbl = (color=C.orange, size=13) => ({ fontFamily:D, fontSize:size, color, letterSpacing:'.06em', textTransform:'uppercase', margin:0 });
const big = (size, color=C.cream)     => ({ fontFamily:D, fontSize:size, color, lineHeight:1, margin:0 });
const txt = (size=17)                 => ({ fontFamily:B, color:MUT, fontSize:size, lineHeight:1.5, margin:0 });
const bx  = (color)                   => ({ border:`2px solid ${color}`, borderRadius:12, padding:'12px 14px' });

// ── Number words ──────────────────────────────────────────────────────────────
const WORDS = ['zero','one','two','three','four','five','six','seven','eight','nine'];
const nw  = n => (n>=0&&n<=9) ? WORDS[n] : String(n);
const nwc = n => { const w=nw(n); return w[0].toUpperCase()+w.slice(1); };

// ── Month names ───────────────────────────────────────────────────────────────
const SHORT_MO = ['J','F','M','A','M','J','J','A','S','O','N','D'];
const FULL_MO  = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December'];

// ── State tile grid (11 cols × 8 rows, 26px tile + 3px gap = 29px step) ──────
// Positions derived exactly from design reference HTML (left = col×29, top = row×29)
const STATE_TILES = [
  ['ME',10,0],
  ['VT',9,1],['NH',10,1],
  ['WA',0,2],['ID',1,2],['MT',2,2],['ND',3,2],['MN',4,2],['IL',5,2],['WI',6,2],['MI',7,2],['NY',8,2],['MA',9,2],['RI',10,2],
  ['OR',0,3],['NV',1,3],['WY',2,3],['SD',3,3],['IA',4,3],['IN',5,3],['OH',6,3],['PA',7,3],['NJ',8,3],['CT',9,3],
  ['CA',0,4],['UT',1,4],['CO',2,4],['NE',3,4],['MO',4,4],['KY',5,4],['WV',6,4],['VA',7,4],['MD',8,4],['DE',9,4],
  ['AZ',1,5],['NM',2,5],['KS',3,5],['AR',4,5],['TN',5,5],['NC',6,5],['SC',7,5],['DC',8,5],
  ['OK',3,6],['LA',4,6],['MS',5,6],['AL',6,6],['GA',7,6],
  ['HI',0,7],['AK',1,7],['TX',3,7],['FL',8,7],['PR',10,7],
];

// ── Card list builder ─────────────────────────────────────────────────────────
function buildCards(d) {
  if (!d) return [];
  const { books, vibes, discovery, shelf, authors, salon, checkIns, states, routes, community } = d;
  const isQuiet = books.logged < 3 && checkIns.totalParkings===0 && routes.planned===0
    && community.swapMeets===0 && salon.joined===0 && authors.discovered===0;
  if (isQuiet) return ['opening','quiet','closing'];
  const cards = ['opening'];
  if (books.goal != null) cards.push('goal');
  cards.push('books');
  if (books.favorites?.total > 0) cards.push('favorites');
  if (vibes.top3Tags?.length > 0 || vibes.formatAudio > 0 || vibes.formatRead > 0) cards.push('howyouread');
  if (discovery.topFoundAt?.length > 0) cards.push('discovery');
  const shelfTotal = shelf.readNextAdded+shelf.recsMade+shelf.postcardsCreated+shelf.setAsideAdded;
  if (shelfTotal > 0) cards.push('shelves');
  if (authors.discovered > 0) cards.push('authors');
  if (salon.joined > 0) cards.push('salon');
  if (checkIns.totalParkings > 0) cards.push('spots');
  if (states.count > 0) cards.push('states');
  if (routes.planned > 0) cards.push('routes');
  if (community.swapMeets > 0) cards.push('swapmeets');
  cards.push('closing');
  return cards;
}

// ── Shared micro-components ───────────────────────────────────────────────────

function Star({ size=34, fill=C.pink }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      <path d="M20 2 L23.5 16.5 L38 20 L23.5 23.5 L20 38 L16.5 23.5 L2 20 L16.5 16.5 Z" fill={fill}/>
    </svg>
  );
}

function Stars({ rating, size=34 }) {
  return (
    <div style={{ display:'flex', gap:4 }}>
      {[1,2,3,4,5].map(n => (
        <Star key={n} size={size} fill={n<=rating ? C.pink : 'rgba(200,216,216,.25)'}/>
      ))}
    </div>
  );
}

function BookCover({ cover, title, width=170, border }) {
  const [err, setErr] = useState(false);
  const h = typeof width === 'number' ? Math.round(width * 1.5) : undefined;
  const style = {
    width, ...(h ? {height:h} : {}), flexShrink:0,
    ...(border ? {border, borderRadius:8} : {borderRadius:8}),
    overflow:'hidden', display:'block',
  };
  if (cover && !err) {
    return (
      <div style={style}>
        <img src={cover} alt={title} onError={()=>setErr(true)}
          style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }}/>
      </div>
    );
  }
  return (
    <div style={{ ...style, background:'rgba(240,58,142,.12)',
      display:'flex', alignItems:'center', justifyContent:'center',
      fontFamily:D, fontSize:28, color:C.pink }}>
      {(title||'?')[0].toUpperCase()}
    </div>
  );
}

// Month bar chart using flex divs matching the reference design
function MonthChart({ byMonth }) {
  const vals  = Array.from({length:12}, (_,i) => byMonth[i+1]??0);
  const max   = Math.max(...vals, 1);
  const best  = vals.indexOf(Math.max(...vals));
  return (
    <div style={{ display:'flex', gap:6, height:190, alignItems:'flex-end', flexShrink:0 }}>
      {vals.map((v,i) => {
        const h = max>0 ? Math.max(2, Math.round((v/max)*132)) : 2;
        const isBest = i===best && v>0;
        return (
          <div key={i} style={{ flex:1, display:'flex', flexDirection:'column',
            justifyContent:'flex-end', alignItems:'center', gap:6, height:'100%' }}>
            <div style={{ width:'100%', height:h, borderRadius:'4px 4px 0 0',
              background: isBest ? C.pink : C.cyan, opacity: isBest ? 1 : 0.75 }}/>
            <span style={{ ...txt(12), color: isBest ? C.pink : MUT }}>{SHORT_MO[i]}</span>
          </div>
        );
      })}
    </div>
  );
}

// State tile map using positioned divs matching the reference layout exactly
function StateTileMap({ visited }) {
  const lit = new Set(visited);
  const CS = 26, STEP = 29;
  return (
    <div style={{ position:'relative', width:319, height:232, flexShrink:0,
      alignSelf:'center', maxWidth:'100%' }}>
      {STATE_TILES.map(([st,col,row]) => {
        const on = lit.has(st);
        return (
          <div key={st} style={{
            position:'absolute', left:col*STEP, top:row*STEP,
            width:CS, height:CS, borderRadius:5,
            background: on ? C.pink : 'rgba(200,216,216,.12)',
            color: on ? C.bg : '#9fb3b3',
            fontFamily:D, fontSize:9,
            display:'flex', alignItems:'center', justifyContent:'center',
          }}>
            {st}
          </div>
        );
      })}
    </div>
  );
}

// ── Card components ───────────────────────────────────────────────────────────
// Each component returns its content — rendered inside a flex:column gap:20 wrapper.

function OpeningCard({ data }) {
  const { opening, year } = data;
  const avatarSrc = opening.avatarId
    ? `${import.meta.env.BASE_URL}images/avatars/${opening.avatarId}.png` : null;
  return (
    <div style={{ flex:1, display:'flex', flexDirection:'column',
      alignItems:'center', justifyContent:'center', gap:22, textAlign:'center' }}>
      <img src={`${import.meta.env.BASE_URL}images/logo-196.png`} alt="Literary Roads"
        style={{ width:230, height:230, objectFit:'contain', borderRadius:36,
          boxShadow:'0 0 40px rgba(77,227,218,.35)' }}/>
      <p style={lbl()}>YOUR YEAR IN REVIEW</p>
      <p style={big(44)}>{year} on the road</p>
      {avatarSrc && (
        <div style={{ display:'flex', alignItems:'center', gap:12 }}>
          <img src={avatarSrc} alt={opening.displayName}
            style={{ width:56, height:56, borderRadius:14,
              border:`2px solid ${C.cyan}`, objectFit:'cover', flexShrink:0 }}/>
          <p style={{ ...txt(), color:C.cream }}>{opening.displayName}'s reading life</p>
        </div>
      )}
      <p style={txt(15)}>Swipe to ride →</p>
    </div>
  );
}

function GoalCard({ data }) {
  const { books, opening } = data;
  const { logged, goal, percentComplete, completed } = books;
  const pct = Math.min(100, percentComplete ?? 0);
  const avatarSrc = opening.avatarId
    ? `${import.meta.env.BASE_URL}images/avatars/${opening.avatarId}.png` : null;
  return (
    <>
      <p style={lbl()}>YOUR GOAL</p>
      <p style={txt()}>You set out to read {nw(goal)} {goal===1?'book':'books'} this year.</p>
      <div style={{ flex:1, display:'flex', flexDirection:'column', justifyContent:'center', gap:22 }}>
        <p style={{ ...big(132, C.cyan), textShadow:'0 0 24px rgba(77,227,218,.5)' }}>{logged}</p>
        <p style={big(22)}>of {nw(goal)} {goal===1?'book':'books'}</p>
        <div style={{ height:14, borderRadius:7, background:'rgba(200,216,216,.2)', overflow:'hidden' }}>
          <div style={{ width:`${pct}%`, height:'100%', background:C.cyan,
            boxShadow:`0 0 10px ${C.cyan}` }}/>
        </div>
        <p style={txt()}>
          {completed
            ? 'You did it.'
            : `${nwc(logged)} ${logged===1?'story':'stories'}. Not a bad stretch of road.`}
        </p>
      </div>
      {avatarSrc && (
        <div style={{ display:'flex', alignItems:'center', gap:10, marginTop:'auto' }}>
          <img src={avatarSrc} alt={opening.displayName}
            style={{ width:36, height:36, borderRadius:9, flexShrink:0,
              border:`1px solid rgba(77,227,218,.4)` }}/>
          <p style={txt(14)}>Your goal, your pace.</p>
        </div>
      )}
    </>
  );
}

function BooksCard({ data }) {
  const { books, year } = data;
  const { logged, rereads=0, byMonth, first, last } = books;

  const vals    = Array.from({length:12}, (_,i) => byMonth[i+1]??0);
  const bestIdx = vals.indexOf(Math.max(...vals));
  const bestCount = vals[bestIdx];
  const bestMonth = FULL_MO[bestIdx];

  const rereadText = rereads > 0
    ? `, including ${nw(rereads)} ${rereads===1?'reread':'rereads'}`
    : '';

  return (
    <>
      <p style={lbl()}>BOOKS READ</p>
      <p style={big(112)}>{logged}</p>
      <p style={txt()}>books finished in {year}{rereadText}.</p>
      <MonthChart byMonth={byMonth}/>
      {bestCount > 0 && (
        <p style={txt()}>
          Your busiest month was{' '}
          <span style={{ color:C.pink }}>{bestMonth}</span>
          {', '}with {nw(bestCount)} {bestCount===1?'book':'books'}.
        </p>
      )}
      {(first || last) && (
        <div style={{ display:'flex', gap:10, marginTop:'auto' }}>
          {first && (
            <div style={{ ...bx(C.cyan), flex:1 }}>
              <p style={lbl(C.cyan, 11)}>FIRST OF THE YEAR</p>
              <p style={{ ...txt(14), color:C.cream, marginTop:6 }}>{first.title}</p>
            </div>
          )}
          {last && (
            <div style={{ ...bx(C.orange), flex:1 }}>
              <p style={lbl(C.orange, 11)}>LAST OF THE YEAR</p>
              <p style={{ ...txt(14), color:C.cream, marginTop:6 }}>{last.title}</p>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function FavoritesCard({ data }) {
  const { books } = data;
  const { favorites } = books;
  if (!favorites?.total) return null;

  if (favorites.total === 1) {
    const b = favorites.items[0];
    return (
      <>
        <p style={lbl()}>FAVORITE OF THE YEAR</p>
        <div style={{ flex:1, display:'flex', flexDirection:'column',
          alignItems:'center', justifyContent:'center', gap:20, textAlign:'center' }}>
          <BookCover cover={b.cover} title={b.title} width={170}
            border={`2px solid ${C.pink}`}/>
          <div style={{ display:'flex', gap:4, justifyContent:'center' }}>
            {[1,2,3,4,5].map(n => <Star key={n} size={34} fill={C.pink}/>)}
          </div>
          <p style={big(26)}>{b.title}</p>
          <p style={txt(15)}>Five starbursts. It stayed with you.</p>
        </div>
      </>
    );
  }

  const grid  = favorites.items.slice(0, 4);
  const extra = favorites.total - grid.length;
  return (
    <>
      <p style={lbl(C.pink)}>FIVE-CAT BOOKS</p>
      <p style={{ ...big(96, C.pink), textShadow:`0 0 22px rgba(240,58,142,.45)` }}>{favorites.total}</p>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
        {grid.map((b,i) => (
          <div key={i} style={{ border:`2px solid ${C.pink}`, borderRadius:8,
            overflow:'hidden', aspectRatio:'2/3' }}>
            <BookCover cover={b.cover} title={b.title} width={'100%'}/>
          </div>
        ))}
      </div>
      {extra > 0 && <p style={txt(13)}>+{extra} more</p>}
    </>
  );
}

function HowYouReadCard({ data }) {
  const { vibes, ratings } = data;
  const { top3Tags=[], formatRead=0, formatAudio=0 } = vibes;
  const { mostCommonRating } = ratings;
  const total    = formatRead + formatAudio;
  const audioPct = total > 0 ? Math.round((formatAudio/total)*100) : 0;
  const readPct  = 100 - audioPct;
  const TAG_FILLS = [C.cyan, C.cream, C.orange];
  const ratingCount = mostCommonRating != null ? (ratings[mostCommonRating] ?? 0) : 0;

  return (
    <>
      <p style={lbl()}>HOW YOU READ</p>
      <p style={txt()}>Your year, in a few words.</p>
      {top3Tags.length > 0 && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:10 }}>
          {top3Tags.map((t,i) => (
            <span key={t.key} style={{
              fontFamily:D, fontSize:13, letterSpacing:'.04em',
              color:C.bg, background:TAG_FILLS[i%3], borderRadius:999, padding:'8px 14px',
            }}>{t.key}</span>
          ))}
        </div>
      )}
      {total > 0 && (
        <div style={{ ...bx(C.cyan), display:'flex', flexDirection:'column', gap:12 }}>
          <p style={lbl(C.cyan, 11)}>LISTENED VS. READ</p>
          <div style={{ display:'flex', alignItems:'baseline', gap:10, flexWrap:'wrap' }}>
            <p style={big(48, C.cyan)}>{formatAudio}</p>
            <p style={{ ...txt(15), color:C.cream }}>listened</p>
            <p style={{ ...big(48), marginLeft:12 }}>{formatRead}</p>
            <p style={{ ...txt(15), color:C.cream }}>in print</p>
          </div>
          <div style={{ display:'flex', height:12, borderRadius:6, overflow:'hidden' }}>
            <div style={{ width:`${audioPct}%`, background:C.cyan }}/>
            <div style={{ width:`${readPct}%`, background:C.cream }}/>
          </div>
        </div>
      )}
      {mostCommonRating != null && (
        <div style={{ ...bx(C.pink), display:'flex', flexDirection:'column', gap:10 }}>
          <p style={lbl(C.pink, 11)}>MOST COMMON RATING</p>
          <Stars rating={mostCommonRating} size={30}/>
          <p style={{ ...txt(15), color:C.cream }}>
            {nwc(ratingCount)} {ratingCount===1?'book':'books'} earned a {mostCommonRating}.
          </p>
        </div>
      )}
      <p style={{ ...txt(14), marginTop:'auto' }}>An excellent year on the page.</p>
    </>
  );
}

function DiscoveryCard({ data }) {
  const { discovery } = data;
  const { topFoundAt=[], coverageNote } = discovery;
  if (!topFoundAt.length) return null;
  const max = topFoundAt[0].count;
  const BAR_COLORS = [C.cyan, C.pink, C.orange, C.cream];

  return (
    <>
      <p style={lbl()}>WHERE YOUR BOOKS CAME FROM</p>
      <p style={txt()}>Most of your reading started with</p>
      <p style={{ ...big(60, C.cyan), textShadow:'0 0 20px rgba(77,227,218,.45)' }}>
        {topFoundAt[0].key}
      </p>
      <div style={{ display:'flex', flexDirection:'column', gap:16, marginTop:8 }}>
        {topFoundAt.slice(0,4).map((t,i) => (
          <div key={t.key} style={{ display:'flex', flexDirection:'column', gap:6 }}>
            <div style={{ display:'flex', justifyContent:'space-between' }}>
              <span style={{ ...txt(15), color:C.cream }}>{t.key}</span>
              <span style={txt(15)}>{t.count}</span>
            </div>
            <div style={{ height:12, borderRadius:6, background:'rgba(200,216,216,.18)' }}>
              <div style={{ width:`${(t.count/max)*100}%`, height:'100%',
                borderRadius:6, background:BAR_COLORS[i%4] }}/>
            </div>
          </div>
        ))}
      </div>
      {coverageNote && (
        <p style={{ ...txt(14), marginTop:'auto' }}>{coverageNote}</p>
      )}
    </>
  );
}

function ShelvesCard({ data }) {
  const { shelf } = data;
  return (
    <>
      <p style={lbl()}>YOUR SHELVES</p>
      <p style={txt()}>A year of stacking books for later.</p>
      <div style={{ display:'flex', gap:12 }}>
        <div style={{ ...bx(C.cyan), flex:1 }}>
          <p style={big(44, C.cyan)}>{shelf.readNextAdded}</p>
          <p style={{ ...txt(14), marginTop:8 }}>added to Read Next</p>
        </div>
        <div style={{ ...bx(C.orange), flex:1 }}>
          <p style={big(44, C.orange)}>{shelf.recsMade}</p>
          <p style={{ ...txt(14), marginTop:8 }}>recommendations you made</p>
        </div>
      </div>
      <div style={{ display:'flex', gap:12 }}>
        <div style={{ ...bx(C.pink), flex:1 }}>
          <p style={big(44, C.pink)}>{shelf.postcardsCreated}</p>
          <p style={{ ...txt(14), marginTop:8 }}>postcards created</p>
        </div>
        <div style={{ ...bx(C.cream), flex:1 }}>
          <p style={big(44, C.cream)}>{shelf.setAsideAdded}</p>
          <p style={{ ...txt(14), marginTop:8 }}>books set aside</p>
        </div>
      </div>
      <p style={{ ...txt(14), marginTop:'auto' }}>
        Your Read Next shelf is a road you haven't driven yet.
      </p>
    </>
  );
}

function AuthorsCard({ data }) {
  const { authors } = data;
  if (!authors.discovered) return null;
  const extra = authors.discovered - authors.topAuthors.length;
  return (
    <>
      <p style={lbl()}>AUTHOR ROOM</p>
      <p style={txt()}>This year you discovered</p>
      <p style={{ ...big(96, C.orange), textShadow:'0 0 22px rgba(245,129,40,.45)' }}>
        {authors.discovered}
      </p>
      <p style={big(24)}>new authors</p>
      <div style={{ display:'flex', flexDirection:'column', gap:10, marginTop:8 }}>
        {authors.topAuthors.map((a,i) => {
          const name  = typeof a === 'string' ? a : a.name;
          const state = typeof a === 'object' ? a.state : '';
          return (
            <div key={i} style={bx(C.cyan)}>
              <p style={{ ...txt(16), color:C.cream }}>{name}</p>
              {state && <p style={txt(13)}>{state}</p>}
            </div>
          );
        })}
      </div>
      <p style={{ ...txt(14), marginTop:'auto' }}>Plenty more waiting down the road.</p>
    </>
  );
}

function SalonCard({ data }) {
  const { salon } = data;
  if (!salon.joined) return null;
  const books = salon.books ?? [];
  const extra = salon.joined - books.length;
  return (
    <>
      <p style={lbl()}>THE SALON</p>
      <p style={txt()}>You pulled up a chair for</p>
      <p style={big(96)}>{salon.joined}</p>
      <p style={big(24)}>{salon.joined===1 ? 'Salon book' : 'Salon books'}</p>
      <div style={{ display:'flex', flexDirection:'column', gap:10, marginTop:8 }}>
        {books.slice(0,3).map((b,i) => (
          <div key={i} style={{ ...bx(C.cream),
            display:'flex', justifyContent:'space-between', alignItems:'center', gap:10 }}>
            <div>
              <p style={{ ...txt(16), color:C.cream }}>{b.title}</p>
              {b.author && <p style={txt(13)}>{b.author}</p>}
            </div>
          </div>
        ))}
        {extra > 0 && <p style={txt(13)}>+{extra} more</p>}
      </div>
      {salon.reviewed > 0 && (
        <p style={{ ...txt(14), marginTop:'auto' }}>
          You reviewed {nw(salon.reviewed)} of {nw(salon.joined)}. Your comments stay in the Salon.
        </p>
      )}
    </>
  );
}

function LiterarySpotsCard({ data }) {
  const { checkIns, states } = data;
  const { totalParkings, distinctSpots, mostVisitedPlace, mostVisitedCount,
          mostCommonType, mostUsedCar, topCity } = checkIns;
  if (!totalParkings) return null;
  const stateCount = states?.count ?? 0;
  const carLabel = mostUsedCar ? (CAR_TYPES[mostUsedCar]?.label ?? mostUsedCar) : null;
  const typeLabel = mostCommonType ? mostCommonType.toLowerCase() : null;

  return (
    <>
      <p style={lbl()}>ON THE MAP</p>
      <p style={txt()}>This year you parked</p>
      <p style={{ ...big(96, C.pink), textShadow:'0 0 22px rgba(240,58,142,.5)' }}>
        {totalParkings}
      </p>
      <p style={{ ...big(22), lineHeight:1.25 }}>
        times, at {distinctSpots} literary {distinctSpots===1?'spot':'spots'}
        {stateCount > 0 ? ` in ${stateCount} ${stateCount===1?'state':'states'}` : ''}
      </p>
      <div style={{ display:'flex', flexDirection:'column', gap:12, marginTop:10 }}>
        {mostVisitedPlace && (
          <div style={bx(C.cyan)}>
            <p style={lbl(C.cyan, 11)}>MOST VISITED</p>
            <p style={{ ...txt(), color:C.cream, marginTop:4 }}>
              {mostVisitedPlace}, {nw(mostVisitedCount)} {mostVisitedCount===1?'time':'times'}.
            </p>
            {typeLabel && (
              <p style={{ ...txt(14), marginTop:4 }}>
                Most of your stops were {typeLabel}s.
              </p>
            )}
          </div>
        )}
        {carLabel && topCity && (
          <div style={bx(C.orange)}>
            <p style={lbl(C.orange, 11)}>WHERE YOU PARKED</p>
            <p style={{ ...txt(), color:C.cream, marginTop:4 }}>
              You parked your {carLabel} most often in {topCity}.
            </p>
          </div>
        )}
      </div>
      <p style={{ ...txt(14), marginTop:'auto' }}>
        Parking is on the honor system, so this is your own tally.
      </p>
    </>
  );
}

function StatesCard({ data }) {
  const { states } = data;
  if (!states.count) return null;
  const { visited } = states;
  const stateCount = visited.filter(s => s!=='DC' && s!=='PR').length;
  const hasDC = visited.includes('DC');

  return (
    <>
      <p style={lbl()}>STATES EXPLORED</p>
      <p style={{ ...big(72, C.pink), textShadow:'0 0 20px rgba(240,58,142,.45)' }}>
        {stateCount}
      </p>
      <p style={big(22)}>{stateCount===1?'state':'states'}{hasDC?', plus D.C.':''}</p>
      <StateTileMap visited={visited}/>
      <p style={{ ...txt(14), marginTop:'auto' }}>
        Puerto Rico and D.C. count, too. Lit tiles are where you've parked.
      </p>
    </>
  );
}

function RoutesCard({ data }) {
  const { routes } = data;
  if (!routes.planned) return null;
  const { planned, biggest } = routes;
  return (
    <>
      <p style={lbl()}>YOU PLANNED</p>
      <p style={txt()}>Not every mile is driven yet.</p>
      <div style={{ display:'flex', gap:12 }}>
        <div style={{ ...bx(C.cyan), flex:1 }}>
          <p style={big(44, C.cyan)}>{planned}</p>
          <p style={{ ...txt(14), marginTop:8 }}>
            {planned===1?'road trip planned':'road trips planned'}
          </p>
        </div>
      </div>
      {biggest && (
        <div style={{ ...bx(C.pink), marginTop:6 }}>
          <p style={lbl(C.pink, 11)}>BIGGEST ROUTE</p>
          {biggest.routeName && (
            <p style={{ ...big(22), marginTop:8 }}>{biggest.routeName}</p>
          )}
          <p style={{ ...txt(15), marginTop:6 }}>
            {[biggest.startCity, biggest.endCity].filter(Boolean).join(' → ')}
            {biggest.stopCount
              ? ` · ${biggest.stopCount} ${biggest.stopCount===1?'stop':'stops'}`
              : ''}
          </p>
        </div>
      )}
      <p style={{ ...txt(14), marginTop:'auto' }}>Plans, not visits. See you out there.</p>
    </>
  );
}

function SwapMeetsCard({ data }) {
  const { community } = data;
  if (!community.swapMeets) return null;
  return (
    <>
      <p style={lbl()}>SWAP MEETS</p>
      <p style={txt()}>You traded books at</p>
      <p style={{ ...big(96, C.cyan), textShadow:'0 0 22px rgba(77,227,218,.45)' }}>
        {community.swapMeets}
      </p>
      <p style={big(24)}>Swap Meets</p>
      <div style={{ display:'flex', flexDirection:'column', gap:10, marginTop:8 }}>
        {community.meets.slice(0,3).map((m,i) => (
          <div key={i} style={bx(C.cyan)}>
            <p style={{ ...txt(16), color:C.cream }}>
              {[m.hostCity, m.hostState].filter(Boolean).join(', ')}
            </p>
            {m.theme && <p style={txt(13)}>{m.theme}</p>}
          </div>
        ))}
      </div>
      <p style={{ ...txt(14), marginTop:'auto' }}>Books travel better in pairs.</p>
    </>
  );
}

function ClosingCard({ data, onClose }) {
  const { user } = useAuth();
  const { year, opening, closing } = data;
  const nextYear    = year + 1;
  const isPostRollover = new Date().getFullYear() > year;
  const avatarSrc   = opening.avatarId
    ? `${import.meta.env.BASE_URL}images/avatars/${opening.avatarId}.png` : null;

  const [goalSet, setGoalSet]   = useState(closing.nextYearGoal ?? null);
  const [saving,  setSaving]    = useState(false);
  const [chosen,  setChosen]    = useState(null);

  const handleSetGoal = async (val) => {
    if (!user || saving) return;
    setSaving(true);
    try {
      if (isPostRollover) await setCurrentGoal(user.uid, val);
      else                await setNextYearGoal(user.uid, val);
      setGoalSet(val);
      setChosen(null);
    } catch (e) { console.error('[YiR closing] set goal:', e); }
    setSaving(false);
  };

  return (
    <>
      <div style={{ flex:1, display:'flex', flexDirection:'column',
        alignItems:'center', justifyContent:'center', gap:20, textAlign:'center' }}>
        <img src={`${import.meta.env.BASE_URL}images/logo-196.png`} alt="Literary Roads"
          style={{ width:150, height:150, objectFit:'contain', borderRadius:26,
            boxShadow:'0 0 30px rgba(240,58,142,.35)' }}/>
        <p style={big(36)}>That's your {year}.</p>
        <p style={txt()}>See you on the road in {nextYear}. The coffee's hot.</p>
        {avatarSrc && (
          <img src={avatarSrc} alt={opening.displayName}
            style={{ width:64, height:64, borderRadius:16,
              border:`2px solid ${C.pink}`, objectFit:'cover' }}/>
        )}
      </div>

      {/* Next-year goal section */}
      <div style={{ ...bx(C.orange), textAlign:'center' }}>
        {goalSet ? (
          <p style={{ ...lbl(C.orange), margin:0 }}>
            Your {nextYear} goal: {goalSet} books
          </p>
        ) : (
          <>
            <p style={{ ...lbl(C.orange), marginBottom:10 }}>
              Set a {nextYear} reading goal?
            </p>
            <div style={{ display:'flex', gap:6, justifyContent:'center', flexWrap:'wrap' }}>
              {QUEST_PRESETS.map(p => (
                <button key={p.value}
                  onClick={() => setChosen(p.value === chosen ? null : p.value)}
                  style={{ fontFamily:D, fontSize:11, letterSpacing:'.05em',
                    padding:'6px 12px', borderRadius:8, cursor:'pointer',
                    border:`1.5px solid ${chosen===p.value ? C.orange : 'rgba(245,129,40,.35)'}`,
                    background: chosen===p.value ? 'rgba(245,129,40,.18)' : 'transparent',
                    color: chosen===p.value ? C.orange : MUT }}>
                  {p.value}
                </button>
              ))}
            </div>
            {chosen && (
              <button onClick={() => handleSetGoal(chosen)} disabled={saving}
                style={{ fontFamily:D, fontSize:12, letterSpacing:'.06em', marginTop:10,
                  padding:'8px 20px', borderRadius:8, cursor:'pointer',
                  background:C.orange, color:C.bg, border:'none',
                  boxShadow:'0 0 12px rgba(245,129,40,.5)' }}>
                {saving ? 'Saving…' : `Set ${nextYear} goal`}
              </button>
            )}
          </>
        )}
      </div>

      <button onClick={onClose}
        style={{ fontFamily:D, fontSize:14, letterSpacing:'.05em', padding:'14px 18px',
          borderRadius:10, background:C.cyan, color:C.bg, border:'none', cursor:'pointer',
          boxShadow:'0 0 14px rgba(77,227,218,.5)' }}>
        CLOSE
      </button>
    </>
  );
}

function QuietYearCard({ data, onClose }) {
  const { year, opening } = data;
  const avatarSrc = opening.avatarId
    ? `${import.meta.env.BASE_URL}images/avatars/${opening.avatarId}.png` : null;
  return (
    <div style={{ flex:1, display:'flex', flexDirection:'column',
      alignItems:'center', justifyContent:'center', gap:20, textAlign:'center' }}>
      <img src={`${import.meta.env.BASE_URL}images/logo-196.png`} alt="Literary Roads"
        style={{ width:150, height:150, objectFit:'contain', borderRadius:26,
          boxShadow:'0 0 30px rgba(77,227,218,.35)' }}/>
      <p style={big(36)}>{year} on the road</p>
      <p style={{ ...txt(15), maxWidth:280 }}>
        A quieter year on the road. The best ones are still ahead.
      </p>
      {avatarSrc && (
        <img src={avatarSrc} alt={opening.displayName}
          style={{ width:56, height:56, borderRadius:14,
            border:`2px solid ${C.cyan}`, objectFit:'cover' }}/>
      )}
      <button onClick={onClose}
        style={{ fontFamily:D, fontSize:14, letterSpacing:'.05em', padding:'14px 18px',
          borderRadius:10, background:C.cyan, color:C.bg, border:'none', cursor:'pointer',
          boxShadow:'0 0 14px rgba(77,227,218,.5)' }}>
        CLOSE
      </button>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function YearInReview({ onBack }) {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [yirData, setYirData]   = useState(null);
  const [loading, setLoading]   = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [cardIdx, setCardIdx]   = useState(0);
  const touchStartX = useRef(null);

  const isAdmin    = user?.uid === ADMIN_UID;
  const yearOverride = isAdmin ? (Number(searchParams.get('year')) || null) : null;
  const year       = yearOverride ?? getYirYear(user?.uid, new Date());
  const forceWrite = isAdmin && searchParams.get('save') === '1';

  const prefersReducedMotion = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    if (!year) {
      const trySnap = async () => {
        const prevYear = new Date().getFullYear() - 1;
        const snap = await readYirSnapshot(user.uid, prevYear);
        if (snap) setYirData(snap);
        else setErrorMsg('not-available');
        setLoading(false);
      };
      trySnap();
      return;
    }
    const load = async () => {
      try {
        if (isAdmin && !forceWrite) {
          const fresh = await computeYearInReview(user.uid, year);
          setYirData(fresh);
        } else {
          const snap = await readYirSnapshot(user.uid, year);
          if (snap) { setYirData(snap); return; }
          const fresh = await computeYearInReview(user.uid, year);
          setYirData(fresh);
          if (!isAdmin || forceWrite) {
            writeYirSnapshot(user.uid, year, fresh).catch(e =>
              console.warn('[YiR] snapshot save failed:', e.message));
          }
        }
      } catch (e) {
        setErrorMsg(e.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user?.uid, year]); // eslint-disable-line react-hooks/exhaustive-deps

  const cards = buildCards(yirData);
  const total = cards.length;

  const goTo = useCallback(i => setCardIdx(() => Math.max(0, Math.min(total-1, i))), [total]);
  const prev = useCallback(() => goTo(cardIdx-1), [cardIdx, goTo]);
  const next = useCallback(() => goTo(cardIdx+1), [cardIdx, goTo]);

  useEffect(() => {
    const handler = e => {
      if (e.key==='ArrowRight'||e.key==='ArrowDown') next();
      else if (e.key==='ArrowLeft'||e.key==='ArrowUp') prev();
      else if (e.key==='Escape') onBack();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [next, prev, onBack]);

  const onTouchStart = e => { touchStartX.current = e.touches[0].clientX; };
  const onTouchEnd   = e => {
    if (touchStartX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    if (dx < -40) next();
    else if (dx > 40) prev();
    touchStartX.current = null;
  };

  function renderCard(id) {
    if (!yirData) return null;
    switch (id) {
      case 'opening':    return <OpeningCard data={yirData}/>;
      case 'goal':       return <GoalCard data={yirData}/>;
      case 'books':      return <BooksCard data={yirData}/>;
      case 'favorites':  return <FavoritesCard data={yirData}/>;
      case 'howyouread': return <HowYouReadCard data={yirData}/>;
      case 'discovery':  return <DiscoveryCard data={yirData}/>;
      case 'shelves':    return <ShelvesCard data={yirData}/>;
      case 'authors':    return <AuthorsCard data={yirData}/>;
      case 'salon':      return <SalonCard data={yirData}/>;
      case 'spots':      return <LiterarySpotsCard data={yirData}/>;
      case 'states':     return <StatesCard data={yirData}/>;
      case 'routes':     return <RoutesCard data={yirData}/>;
      case 'swapmeets':  return <SwapMeetsCard data={yirData}/>;
      case 'closing':    return <ClosingCard data={yirData} onClose={onBack}/>;
      case 'quiet':      return <QuietYearCard data={yirData} onClose={onBack}/>;
      default:           return null;
    }
  }

  return (
    <div style={{ position:'fixed', inset:0, background:C.bg, zIndex:10000,
      display:'flex', alignItems:'stretch', justifyContent:'center', overflow:'hidden' }}>
      <style>{`@keyframes yir-fade{from{opacity:0}to{opacity:1}}`}</style>

      {/* Phone-width column */}
      <div style={{ width:'100%', maxWidth:390, position:'relative', display:'flex',
        flexDirection:'column' }}>

        {/* Floating top bar: progress segments + close */}
        <div style={{ position:'absolute', top:0, left:0, right:0, zIndex:10,
          display:'flex', alignItems:'center', gap:8, padding:'12px 14px' }}>
          <div style={{ flex:1, display:'flex', gap:3 }}
            role="progressbar" aria-valuenow={cardIdx+1} aria-valuemax={total}
            aria-label={`Card ${cardIdx+1} of ${total}`}>
            {cards.map((_,i) => (
              <div key={i} style={{
                flex:1, height:4, borderRadius:2,
                background: i<=cardIdx ? C.cyan : 'rgba(200,216,216,.25)',
                boxShadow: i<=cardIdx ? `0 0 6px ${C.cyan}` : 'none',
              }}/>
            ))}
          </div>
          <button onClick={onBack} aria-label="Close Year in Review"
            style={{ background:'none', border:'none', cursor:'pointer',
              color:'rgba(255,255,255,.6)', fontFamily:D, fontSize:20,
              lineHeight:1, padding:'0 4px', flexShrink:0 }}>
            ×
          </button>
        </div>

        {/* Card area */}
        <div style={{ flex:1, position:'relative', overflow:'hidden' }}
          onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>

          {loading && (
            <div style={{ position:'absolute', inset:0, background:BG,
              display:'flex', alignItems:'center', justifyContent:'center' }}>
              <p style={lbl(MUT)}>LOADING...</p>
            </div>
          )}

          {errorMsg==='not-available' && (
            <div style={{ position:'absolute', inset:0, background:BG,
              display:'flex', flexDirection:'column', alignItems:'center',
              justifyContent:'center', padding:'0 32px', gap:20 }}>
              <img src={`${import.meta.env.BASE_URL}images/logo-196.png`} alt="Literary Roads"
                style={{ width:100, borderRadius:20, boxShadow:'0 0 20px rgba(77,227,218,.3)' }}/>
              <p style={{ ...txt(16), textAlign:'center' }}>
                Your Year in Review opens on December 31.
              </p>
              <button onClick={onBack}
                style={{ fontFamily:D, fontSize:11, letterSpacing:'.1em',
                  padding:'12px 28px', borderRadius:10, background:C.cyan,
                  color:C.bg, border:'none', cursor:'pointer' }}>
                BACK
              </button>
            </div>
          )}

          {errorMsg && errorMsg!=='not-available' && (
            <div style={{ position:'absolute', inset:0, background:BG,
              display:'flex', flexDirection:'column', alignItems:'center',
              justifyContent:'center', padding:'0 32px', gap:20 }}>
              <p style={{ ...txt(14), textAlign:'center' }}>
                Something went wrong loading your review.
              </p>
              <button onClick={onBack}
                style={{ fontFamily:D, fontSize:11, letterSpacing:'.1em',
                  padding:'12px 28px', borderRadius:10, background:C.cyan,
                  color:C.bg, border:'none', cursor:'pointer' }}>
                BACK
              </button>
            </div>
          )}

          {!loading && !errorMsg && yirData && cards.length>0 && (
            <div key={cardIdx} style={{
              position:'absolute', inset:0, background:BG,
              display:'flex', flexDirection:'column', gap:20,
              padding:'56px 28px 32px', // 44px for bar + 12px internal
              overflowY:'auto', boxSizing:'border-box',
              animation: prefersReducedMotion ? 'none' : 'yir-fade 0.25s ease',
            }}>
              {renderCard(cards[cardIdx])}
            </div>
          )}
        </div>

        {/* Tap zones with faint chevrons */}
        {!loading && !errorMsg && total>1 && (
          <>
            <button onClick={prev} aria-label="Previous card" disabled={cardIdx===0}
              style={{ position:'absolute', top:40, left:0, bottom:0, width:'33%',
                background:'transparent', border:'none', display:'flex',
                alignItems:'center', justifyContent:'flex-start', paddingLeft:10,
                cursor: cardIdx===0 ? 'default' : 'pointer', zIndex:5 }}>
              {cardIdx > 0 && (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"
                  style={{ opacity:0.3 }}>
                  <polyline points="15 18 9 12 15 6" stroke={C.cyan} strokeWidth="2.5"
                    strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </button>
            <button onClick={next} aria-label="Next card" disabled={cardIdx===total-1}
              style={{ position:'absolute', top:40, right:0, bottom:0, width:'33%',
                background:'transparent', border:'none', display:'flex',
                alignItems:'center', justifyContent:'flex-end', paddingRight:10,
                cursor: cardIdx===total-1 ? 'default' : 'pointer', zIndex:5 }}>
              {cardIdx < total-1 && (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"
                  style={{ opacity:0.3 }}>
                  <polyline points="9 18 15 12 9 6" stroke={C.cyan} strokeWidth="2.5"
                    strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
