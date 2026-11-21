import { useEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { useStore, extractStyle } from '../store';
import {
  AXIA_ID, loadProfileStore, saveProfileStore, allProfiles, newProfileId, matchesProfile,
} from '../lib/profiles';

// ── Style profiles (top of the sidebar) ──────────────────────────────────────
// A named, reusable LOOK for graphs: colors, gridlines, type sizes, title
// alignment, key placement, markers, error display, point labels, axis break.
// Closed: the current profile's name, a "modified" line with update/revert
// once you've changed something, and a star for the new-graph default.
// Open: every profile (click to apply), rename/update/delete per row, and
// "save current as…" at the bottom.

const Icon = ({ d, size = 14, fill = 'none' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const Chevron = ({ open }) => <Icon d={<polyline points={open ? '18 15 12 9 6 15' : '6 9 12 15 18 9'} />} />;
const Star = ({ on }) => <Icon fill={on ? 'currentColor' : 'none'} d={<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2" />} />;
const Pencil = () => <Icon size={13} d={<><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>} />;
const Refresh = () => <Icon size={13} d={<><polyline points="23 4 23 10 17 10" /><path d="M20.5 15a9 9 0 1 1-2.1-9.4L23 10" /></>} />;
const Trash = () => <Icon size={13} d={<><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></>} />;
const Check = () => <Icon size={13} d={<polyline points="20 6 9 17 4 12" />} />;

/** Tiny swatch strip so profiles are recognizable at a glance. */
function Preview({ s }) {
  return (
    <span className="sp-preview" aria-hidden style={{ background: s.chartBgColor, borderColor: s.chartLineHex }}>
      <span style={{ background: s.chartAxisLabelHex }} />
      <span className={s.markerStyle === 'flat' ? 'flat' : 'ring'} />
    </span>
  );
}

export default function StyleProfiles() {
  const { state, dispatch } = useStore();
  const [store, setStore] = useState(loadProfileStore);
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(null); // profile id
  const [renameDraft, setRenameDraft] = useState('');
  const wrapRef = useRef(null);
  const menuRef = useRef(null);

  const profiles = useMemo(() => allProfiles(store), [store]);
  const current = useMemo(() => extractStyle(state), [state]);

  // Which profile is this graph on? The one it was given, or (for graphs that
  // predate profiles) whichever profile it happens to match exactly.
  const active = profiles.find(p => p.id === state.styleProfileId)
    || profiles.find(p => matchesProfile(current, p))
    || null;
  const modified = !!active && !matchesProfile(current, active);

  const persist = (next) => { setStore(next); saveProfileStore(next); };

  useEffect(() => {
    if (!open) return;
    if (menuRef.current) gsap.fromTo(menuRef.current, { opacity: 0, y: -4 }, { opacity: 1, y: 0, duration: 0.14, ease: 'power2.out' });
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);

  // Pick up profiles saved from another tab/window.
  useEffect(() => {
    const onStorage = (e) => { if (e.key === 'graphtool:styleProfiles') setStore(loadProfileStore()); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const apply = (p) => { dispatch({ type: 'APPLY_STYLE', settings: p.settings, profileId: p.id }); setOpen(false); };
  const revert = () => active && dispatch({ type: 'APPLY_STYLE', settings: active.settings, profileId: active.id });

  const saveAsNew = () => {
    const name = newName.trim();
    if (!name) return;
    const p = { id: newProfileId(), name, settings: current, updatedAt: Date.now() };
    persist({ ...store, profiles: [...store.profiles, p] });
    dispatch({ type: 'APPLY_STYLE', settings: current, profileId: p.id }); // this graph is now "on" it
    setNewName('');
  };
  const updateProfile = (id) => {
    persist({ ...store, profiles: store.profiles.map(p => (p.id === id ? { ...p, settings: current, updatedAt: Date.now() } : p)) });
    dispatch({ type: 'APPLY_STYLE', settings: current, profileId: id });
  };
  const remove = (p) => {
    if (!confirm(`Delete the profile "${p.name}"? Graphs keep their current look.`)) return;
    persist({
      profiles: store.profiles.filter(x => x.id !== p.id),
      defaultId: store.defaultId === p.id ? AXIA_ID : store.defaultId,
    });
  };
  const commitRename = () => {
    const name = renameDraft.trim();
    if (name) persist({ ...store, profiles: store.profiles.map(p => (p.id === renaming ? { ...p, name } : p)) });
    setRenaming(null);
  };
  const star = (id) => persist({ ...store, defaultId: id });

  return (
    <div className="sp" ref={wrapRef}>
      <div className="sp-head">
        <span className="field-label" style={{ margin: 0 }}>style profile</span>
        {active && (
          <button className={`sp-star${store.defaultId === active.id ? ' on' : ''}`}
            title={store.defaultId === active.id ? 'New graphs start with this profile' : 'Use this profile for new graphs'}
            onClick={() => star(active.id)}>
            <Star on={store.defaultId === active.id} />
          </button>
        )}
      </div>

      <button className={`sp-trigger${open ? ' open' : ''}`} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {active ? <Preview s={active.settings} /> : <Preview s={current} />}
        <span className="sp-name">{active ? active.name : 'Custom style'}</span>
        {modified && <span className="sp-dot" title="Changed since this profile was applied" />}
        {active?.builtIn && <span className="sp-badge">built in</span>}
        <Chevron open={open} />
      </button>

      {(modified || !active) && !open && (
        <div className="sp-modified">
          <span>{active ? 'modified' : 'not saved as a profile'}</span>
          {active && !active.builtIn && <button className="link-btn" onClick={() => updateProfile(active.id)}>update “{active.name}”</button>}
          {active && <button className="link-btn" onClick={revert}>revert</button>}
          {(!active || active.builtIn) && <button className="link-btn" onClick={() => setOpen(true)}>save as profile…</button>}
        </div>
      )}

      {open && (
        <div className="sp-menu" ref={menuRef} role="listbox">
          {profiles.map(p => {
            const isActive = active?.id === p.id;
            return (
              <div key={p.id} className={`sp-row${isActive ? ' active' : ''}`} role="option" aria-selected={isActive}>
                {renaming === p.id ? (
                  <input className="sp-rename" autoFocus value={renameDraft}
                    onChange={e => setRenameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(null); }} />
                ) : (
                  <button className="sp-apply" onClick={() => apply(p)} title={`Apply "${p.name}" to this graph`}>
                    <Preview s={p.settings} />
                    <span className="sp-name">{p.name}</span>
                    {p.builtIn && <span className="sp-badge">built in</span>}
                    {isActive && <span className="sp-check"><Check /></span>}
                  </button>
                )}
                <div className="sp-actions">
                  <button className={`sp-icon${store.defaultId === p.id ? ' starred' : ''}`} onClick={() => star(p.id)}
                    title={store.defaultId === p.id ? 'New graphs start with this profile' : 'Use for new graphs'}>
                    <Star on={store.defaultId === p.id} />
                  </button>
                  {!p.builtIn && <>
                    <button className="sp-icon" title="Rename" onClick={() => { setRenaming(p.id); setRenameDraft(p.name); }}><Pencil /></button>
                    <button className="sp-icon" title="Update with this graph's current look" onClick={() => updateProfile(p.id)}><Refresh /></button>
                    <button className="sp-icon danger" title="Delete profile" onClick={() => remove(p)}><Trash /></button>
                  </>}
                </div>
              </div>
            );
          })}
          <div className="sp-new">
            <input placeholder="Save current look as…" value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') saveAsNew(); }} />
            <button className="btn primary" disabled={!newName.trim()} onClick={saveAsNew}>save</button>
          </div>
          <div className="sp-foot">colors, gridlines, type sizes, title alignment, key, markers, error bars, point labels, axis break · ★ = new graphs</div>
        </div>
      )}
    </div>
  );
}
