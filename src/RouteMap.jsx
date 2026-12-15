import React from 'react';
import { routeReason } from './intelligence.mjs';

// The original semifinal-seat illustration with three qualification routes.
const teams = [
  { name: 'Bangladesh', open: 'M71 155 V129 Q71 110 90 104 L199 69 Q211 65 211 49 V11', closed: 'M71 155 V129 Q71 110 90 104 L144 87', x: 144 },
  { name: 'Australia', open: 'M240 155 V7', closed: 'M240 155 V87', x: 240 },
  { name: 'Afghanistan', open: 'M409 155 V129 Q409 110 390 104 L281 69 Q269 65 269 49 V11', closed: 'M409 155 V129 Q409 110 390 104 L336 87', x: 336 },
];
export function RouteMap({ result, winner, team }) {
  return (
    <figure className="illustration" aria-label="Three routes to the semifinal seat">
      <div className="seat">
        <img src="/seat.webp" alt="A folding green stadium seat stamped SEMIFINAL and 01" width="540" height="680" />
      </div>
      <svg className="routes" viewBox="0 0 480 158" preserveAspectRatio="none" aria-hidden="true">
        {teams.map(({ name, open, closed, x }) => {
          const active = result.open[name];
          const ink = name.toLowerCase();
          return (
            <g className={ink} key={name}>
              <path id={`path-${name}`} className={`route ${ink}${active ? '' : ' closed'}`} d={active ? open : closed} />
              <circle id={`end-${name}`} cx={x} cy="87" r="5" visibility={active ? 'hidden' : 'visible'} />
            </g>
          );
        })}
      </svg>
      <div className="endpoints" aria-hidden="true">
        {teams.map(({ name }) => <span key={name}>{routeReason(name, result, winner)}</span>)}
      </div>
      <figcaption className="teams">
        {teams.map(({ name }) => (
          <div className={name.toLowerCase()} key={name}>
            <strong>{name}</strong>
            <span>{name === team ? (result.qualifier === team ? 'Your team · Qualified' : 'Your team') : name === result.qualifier ? 'Qualified' : winner ? 'Finished' : 'Playing'}</span>
            <span className="sr-only">{routeReason(name, result, winner) || (!winner ? 'Route open' : '')}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}

