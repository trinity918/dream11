import React, { useEffect, useRef } from 'react';
import { useAnchoredPanel } from './floating.mjs';

// The programme's contents. Hashes are the routes; legacy routes map onto the
// section they belong to so the active marker stays truthful.
export const sections = [
  { hash: '#overview', num: '01', label: 'Overview', blurb: 'Why the same four means different things.' },
  { hash: '#live', num: '02', label: 'Live App', blurb: 'Follow the chase with Pulse and trace each decision.' },
  { hash: '#qualification', num: '03', label: 'Qualification', blurb: 'Why the speed of a win matters.' },
  { hash: '#intelligence', num: '04', label: 'Fan Views', blurb: 'See who benefits from the same ball.' },
  { hash: '#lab', num: '05', label: 'Scenario Lab', blurb: 'Change the finish and compare outcomes.' },
  { hash: '#architecture', num: '06', label: 'How It Works', blurb: 'How the replay infers what matters to you.' },
];

const legacy = { '': '#overview', '#': '#overview', '#replay':'#overview', '#journey':'#live', '#ball-71': '#qualification', '#ball-72': '#qualification',
  '#endings': '#lab', '#solution': '#architecture' };

export function sectionFor(route) {
  const hash = legacy[route] ?? route;
  return sections.find(section => section.hash === hash) ?? sections[0];
}

function SectionLinks({ current, onNavigate }) {
  return (
    <ol>
      {sections.map(section => (
        <li key={section.hash}>
          <a href={section.hash} aria-current={section === current ? 'page' : undefined} onClick={onNavigate}>
            <span className="section-num" aria-hidden="true">{section.num}</span> {section.label}
          </a>
        </li>
      ))}
    </ol>
  );
}

// Wide screens: a single contents row beneath the masthead's double rule.
export function SectionStrip({ route }) {
  return (
    <nav className="section-strip" aria-label="Sections">
      <SectionLinks current={sectionFor(route)} />
    </nav>
  );
}

// Compact screens: the masthead's right slot becomes a Contents trigger. Both the
// edition label and the trigger occupy one grid cell, so the slot keeps exactly
// the size it always had and the masthead geometry does not change.
export function EditionSlot({ route, open, onToggle, onClose }) {
  const anchorRef = useRef(null);
  const panelRef = useRef(null);
  const current = sectionFor(route);
  const { style, onBlur } = useAnchoredPanel({ anchorRef, panelRef, open, onClose, maxWidth: 320 });
  useEffect(() => {
    if (open) panelRef.current?.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
  }, [open]);
  return (
    <span className="edition edition-slot">
      <span className="edition-text">Historical replay</span>
      <button ref={anchorRef} type="button" className="contents-trigger" aria-expanded={open}
        aria-controls={open ? 'contents-panel' : undefined} onClick={onToggle}>
        Contents <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <nav id="contents-panel" ref={panelRef} tabIndex={-1} className="contents-panel" aria-label="Sections" style={style} onBlur={onBlur}>
          <div className="pulse-popover-arrow" aria-hidden="true" />
          <div className="contents-panel-scroll">
          <p className="contents-panel-heading">In this programme</p>
          <ol>
            {sections.map(section => (
              <li key={section.hash}>
                <a href={section.hash} aria-current={section === current ? 'page' : undefined} onClick={onClose}>
                  <strong><span className="section-num">{section.num}</span> {section.label}</strong>
                  <span>{section.blurb}</span>
                </a>
              </li>
            ))}
          </ol>
          </div>
        </nav>
      )}
    </span>
  );
}

// End-of-page continuation, so every section leads on to the next.
export function NextSection({ route }) {
  const index = sections.indexOf(sectionFor(route));
  const next = sections[(index + 1) % sections.length];
  return (
    <a className="next-section" href={next.hash}>
      <span>Next</span> <strong>{next.num} {next.label}</strong> <span aria-hidden="true">→</span>
    </a>
  );
}
