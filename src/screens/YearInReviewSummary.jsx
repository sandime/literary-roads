import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { readYirSnapshot, getYirYear } from '../utils/yirWindow';
import { ADMIN_UID } from '../utils/newsletterAdmin';

// ── Palette ───────────────────────────────────────────────────────────────────
const C = { bg:'#0d1124', cyan:'#4DE3DA', pink:'#F03A8E', orange:'#F58128', cream:'#F5EBD6' };
const MUT = '#c8d8d8';
const BG  = 'radial-gradient(ellipse at 20% 90%,rgba(77,227,218,.12),transparent 55%),#0d1124';
const D   = '"Bungee", system-ui, sans-serif';
const B   = '"Special Elite", Georgia, serif';

const lbl = (c=C.orange, s=12) => ({ fontFamily:D, fontSize:s, color:c, letterSpacing:'.07em', textTransform:'uppercase', margin:0 });
const big = (s, c=C.cream)     => ({ fontFamily:D, fontSize:s, color:c, lineHeight:1, margin:0 });
const txt = (s=15)              => ({ fontFamily:B, color:MUT, fontSize:s, lineHeight:1.5, margin:0 });
const bx  = (c)                 => ({ border:`1.5px solid ${c}`, borderRadius:10, padding:'10px 12px' });
const pill = (c) => ({
  display:'inline-block', padding:'5px 12px', borderRadius:999,
  fontFamily:D, fontSize:11, letterSpacing:'.05em',
  background: c, color: C.bg,
});

function BookCover({ cover, title }) {
  const [err, setErr] = useState(false);
  const w = 70, h = 105;
  if (cover && !err) {
    return (
      <div style={{ width:w, height:h, borderRadius:6, overflow:'hidden', flexShrink:0,
        border:`1.5px solid rgba(240,58,142,.3)` }}>
        <img src={cover} alt={title} onError={() => setErr(true)}
          style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }}/>
      </div>
    );
  }
  return (
    <div style={{ width:w, height:h, borderRadius:6, flexShrink:0,
      background:'rgba(240,58,142,.12)', border:`1.5px solid rgba(240,58,142,.3)`,
      display:'flex', alignItems:'center', justifyContent:'center',
      fontFamily:D, fontSize:22, color:C.pink }}>
      {(title||'?')[0].toUpperCase()}
    </div>
  );
}

function Section({ title, color, children }) {
  return (
    <div style={{ marginBottom:28 }}>
      <p style={{ ...lbl(color), marginBottom:14 }}>{title}</p>
      {children}
    </div>
  );
}

export default function YearInReviewSummary({ onBack }) {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  const isAdmin    = user?.uid === ADMIN_UID;
  const yearParam  = Number(searchParams.get('year')) || null;
  const year       = yearParam ?? getYirYear(user?.uid, new Date()) ?? new Date().getFullYear() - 1;

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    readYirSnapshot(user.uid, year).then(snap => {
      if (snap) setData(snap);
      else setError('No summary available for this year yet.');
      setLoading(false);
    }).catch(e => { setError(e.message); setLoading(false); });
  }, [user?.uid, year]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position:'fixed', inset:0, background:C.bg, zIndex:10001,
      overflowY:'auto', display:'flex', flexDirection:'column', alignItems:'center' }}>
      <style>{`@keyframes ysum-fade{from{opacity:0}to{opacity:1}}`}</style>

      {/* Top bar */}
      <div style={{ position:'sticky', top:0, left:0, right:0, zIndex:10,
        background:'rgba(13,17,36,.92)', backdropFilter:'blur(8px)',
        display:'flex', alignItems:'center', justifyContent:'space-between',
        padding:'12px 16px', width:'100%', boxSizing:'border-box',
        borderBottom:'1px solid rgba(77,227,218,.12)' }}>
        <button onClick={onBack} style={{ background:'none', border:'none', cursor:'pointer',
          fontFamily:D, fontSize:18, color:'rgba(255,255,255,.55)', padding:'0 4px' }}>
          ←
        </button>
        <p style={lbl(C.cyan, 11)}>{year} IN FULL</p>
        <div style={{ width:28 }}/>
      </div>

      {loading && (
        <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <p style={lbl(MUT)}>LOADING…</p>
        </div>
      )}

      {error && (
        <div style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center',
          justifyContent:'center', gap:16, padding:'0 32px', textAlign:'center' }}>
          <p style={txt()}>{error}</p>
          <button onClick={onBack}
            style={{ fontFamily:D, fontSize:11, letterSpacing:'.1em', padding:'11px 24px',
              borderRadius:10, background:C.cyan, color:C.bg, border:'none', cursor:'pointer' }}>
            BACK
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <div style={{ width:'100%', maxWidth:420, padding:'24px 24px 60px',
          boxSizing:'border-box', animation:'ysum-fade .25s ease' }}>

          {/* ── Five-star books ── */}
          {(data.books?.favorites?.items?.length > 0) && (
            <Section title="Five-Cat Books" color={C.pink}>
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                {data.books.favorites.items.map((b, i) => (
                  <div key={i} style={{ display:'flex', gap:12, alignItems:'flex-start' }}>
                    <BookCover cover={b.cover} title={b.title}/>
                    <div style={{ flex:1, minWidth:0 }}>
                      <p style={{ ...txt(14), color:C.cream, marginBottom:3 }}>{b.title}</p>
                      <p style={txt(12)}>{b.author}</p>
                      {b.isReread && (
                        <span style={{ ...pill('rgba(240,58,142,.2)'), color:C.pink,
                          fontSize:10, marginTop:4, background:'transparent',
                          border:`1px solid ${C.pink}`, padding:'2px 8px' }}>
                          reread
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* ── Authors discovered ── */}
          {(() => {
            const list = data.authors?.allAuthors ?? data.authors?.topAuthors ?? [];
            if (!list.length) return null;
            return (
              <Section title={`${data.authors.discovered} New Authors`} color={C.orange}>
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  {list.map((a, i) => (
                    <div key={i} style={{ ...bx(C.orange),
                      display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                      <p style={{ ...txt(14), color:C.cream, margin:0 }}>{a.name}</p>
                      {a.state && <p style={{ ...txt(12), margin:0 }}>{a.state}</p>}
                    </div>
                  ))}
                </div>
              </Section>
            );
          })()}

          {/* ── Salon books ── */}
          {(data.salon?.books?.length > 0) && (
            <Section title={`${data.salon.joined} Salon Books`} color={C.cream}>
              <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                {data.salon.books.map((b, i) => (
                  <div key={i} style={bx(C.cream)}>
                    <p style={{ ...txt(14), color:C.cream, margin:0 }}>{b.title}</p>
                    {b.author && <p style={{ ...txt(12), marginTop:3, margin:0 }}>{b.author}</p>}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* ── Literary spots ── */}
          {(() => {
            const places = data.checkIns?.allPlaces ?? data.checkIns?.topPlaces ?? [];
            if (!places.length) return null;
            const max = places[0]?.count ?? 1;
            return (
              <Section title={`${data.checkIns.totalParkings} Parkings, ${data.checkIns.distinctSpots} Spots`} color={C.pink}>
                <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                  {places.map((p, i) => (
                    <div key={i} style={{ display:'flex', flexDirection:'column', gap:4 }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline' }}>
                        <span style={{ ...txt(14), color:C.cream }}>{p.key}</span>
                        <span style={txt(13)}>{p.count}×</span>
                      </div>
                      <div style={{ height:6, borderRadius:3, background:'rgba(200,216,216,.12)' }}>
                        <div style={{ width:`${(p.count/max)*100}%`, height:'100%',
                          borderRadius:3, background:C.pink }}/>
                      </div>
                    </div>
                  ))}
                </div>
              </Section>
            );
          })()}

          {/* ── Swap meets ── */}
          {(data.community?.meets?.length > 0) && (
            <Section title={`${data.community.swapMeets} Swap Meets`} color={C.cyan}>
              <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                {data.community.meets.map((m, i) => (
                  <div key={i} style={bx(C.cyan)}>
                    <p style={{ ...txt(14), color:C.cream, margin:0 }}>
                      {[m.hostCity, m.hostState].filter(Boolean).join(', ')}
                    </p>
                    {m.theme && <p style={{ ...txt(12), marginTop:3, margin:0 }}>{m.theme}</p>}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* ── Routes planned ── */}
          {(() => {
            const all = data.routes?.allRoutes ?? (data.routes?.biggest ? [data.routes.biggest] : []);
            if (!all.length) return null;
            return (
              <Section title={`${data.routes.planned} Routes Planned`} color={C.cyan}>
                <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                  {all.map((r, i) => (
                    <div key={i} style={{ ...bx(C.cyan), display:'flex', flexDirection:'column', gap:4 }}>
                      {r.routeName && (
                        <p style={{ ...txt(14), color:C.cream, margin:0 }}>{r.routeName}</p>
                      )}
                      <p style={{ ...txt(13), margin:0 }}>
                        {[r.startCity, r.endCity].filter(Boolean).join(' → ')}
                        {r.stopCount > 0 ? ` · ${r.stopCount} stop${r.stopCount !== 1 ? 's' : ''}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </Section>
            );
          })()}

          {/* Footer */}
          <div style={{ textAlign:'center', marginTop:16 }}>
            <p style={{ ...txt(13), color:'rgba(200,216,216,.35)' }}>
              {year} · Literary Roads
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
