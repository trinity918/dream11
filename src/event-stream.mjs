import fixture from './replay-events.json' with {type: 'json'};

export const feed = {id: fixture.id, version: fixture.version};
const identity = value => typeof value === 'string' && /^[a-z0-9-]{1,80}$/.test(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function initialStream() {
  return {sequence: 0, at: 0, match: null, fixtures: [], seen: {}};
}

export function reduceEvent(stream, event) {
  const reject = reason => ({stream, reason});
  if (!event || !identity(event.id) || !integer(event.sequence, 1, Number.MAX_SAFE_INTEGER) ||
      !integer(event.at, 0, Number.MAX_SAFE_INTEGER) || !['historical', 'synthetic'].includes(event.provenance)) return reject('invalid-envelope');
  if (Object.hasOwn(stream.seen, event.id)) {
    return reject(stream.seen[event.id] === event.sequence ? 'duplicate-event' : 'conflicting-event-id');
  }
  if (event.sequence <= stream.sequence || event.at < stream.at) return reject('delayed-event');
  if (event.sequence !== stream.sequence + 1) return reject('out-of-order-event');

  let {match, fixtures} = stream;
  switch (event.kind) {
    case 'seed': {
      const seed = event.score;
      if (match || !seed || !integer(seed.runs, 0, 500) || !integer(seed.wickets, 0, 9) ||
          !integer(seed.quota, 1, 120) || !integer(seed.balls, 0, seed.quota - 1) ||
          !integer(seed.target, seed.runs + 1, 501)) return reject('invalid-seed');
      const {runs, wickets, balls, target, quota} = seed;
      match = {id: event.id, runs, wickets, balls, target, quota};
      break;
    }
    case 'delivery': {
      if (!match || match.winner || match.wickets >= 10 || match.balls >= match.quota || match.runs >= match.target ||
          typeof event.legal !== 'boolean' || !integer(event.runs, 0, 12) || !integer(event.wickets, 0, 1) ||
          event.ball !== match.balls + Number(event.legal)) return reject('invalid-delivery');
      match = {...match, id: event.id, runs: match.runs + event.runs, wickets: match.wickets + event.wickets, balls: event.ball};
      break;
    }
    case 'revision':
      if (!match || match.winner || match.runs >= match.target || match.wickets >= 10 || match.balls >= match.quota ||
          event.ball !== match.balls || !integer(event.target, match.runs + 1, 501) ||
          !integer(event.quota, match.balls + 1, match.quota)) return reject('invalid-revision');
      match = {...match, id: event.id, target: event.target, quota: event.quota};
      break;
    case 'result': {
      const chaserWon = match && match.runs >= match.target;
      const winner = chaserWon ? 'Bangladesh' : 'Afghanistan';
      const margin = match && (chaserWon ? 10 - match.wickets : match.target - 1 - match.runs);
      if (!match || match.winner || event.winner !== winner || event.margin !== margin || !integer(event.margin, 1, 500) ||
          event.ball !== match.balls || match.wickets < 10 && match.balls < match.quota && match.runs < match.target) return reject('invalid-result');
      match = {...match, id: event.id, winner: event.winner, margin: event.margin};
      break;
    }
    case 'fixture': {
      const item = event.fixture;
      if (!match?.winner || !identity(item?.id) || !Array.isArray(item.teams) || item.teams.length !== 2 ||
          !item.teams.every(team => typeof team === 'string' && team.trim()) || typeof item.when !== 'string' ||
          typeof item.venue !== 'string' || !Number.isFinite(Date.parse(item.startsAt)) ||
          event.provenance !== 'historical' || !/^https:\/\/www\.icc-cricket\.com\//.test(item.source) ||
          fixtures.some(known => known.id === item.id)) return reject('unverified-fixture');
      fixtures = [...fixtures, item];
      break;
    }
    case 'clock':
      if (event.provenance !== 'synthetic') return reject('invalid-clock');
      break;
    default:
      return reject('unknown-event-kind');
  }
  return {reason: 'accepted', stream: {sequence: event.sequence, at: event.at, match, fixtures,
    seen: {...stream.seen, [event.id]: event.sequence}}};
}

function localEnvelopes() {
  const envelopes = [];
  const inserted = fixture.simulation.events;
  const originals = new Map();
  let sequence = 0;
  let at = 0;
  function emit(record, advance = fixture.simulation.secondsPerEvent) {
    at += advance;
    const envelope = {...record, sequence: ++sequence, at};
    envelopes.push(envelope);
    originals.set(record.id, envelope);
  }
  function simulateAfter(after) {
    for (const event of inserted.filter(item => item.after === after)) {
      if (event.kind === 'redelivery') {
        envelopes.push({...originals.get(event.eventId), replayEnvelope: event.id});
      } else if (event.kind === 'fixture') {
        // The ICC confirmed the opponents after the match. The relative replay
        // offset compresses that wait and does not represent publication time.
        emit({id: event.id, kind: 'fixture', provenance: 'historical', fixture: fixture.fixture}, event.advance);
      } else {
        emit({id: event.id, kind: 'clock', provenance: 'synthetic'}, event.advance);
      }
    }
  }
  simulateAfter('start');
  emit({id: 'chase-seed', kind: 'seed', provenance: 'historical', source: 'balls', score: fixture.seed});
  fixture.deliveries.forEach((tag, index) => {
    const ball = fixture.seed.balls + index + 1;
    const id = `ball-${ball}`;
    emit({id, kind: 'delivery', provenance: 'historical', source: 'balls', ball, legal: true,
      runs: tag === '1lb' ? 1 : tag === 'w' ? 0 : tag, wickets: Number(tag === 'w'), ...(tag === '1lb' && {extra: 'leg-bye'})});
    if (ball === fixture.revision.afterBall) {
      emit({id: 'rain', kind: 'revision', provenance: 'historical', source: 'rain', ball,
        target: fixture.revision.target, quota: fixture.revision.quota});
    }
    simulateAfter(id);
  });
  emit({id: 'result', kind: 'result', provenance: 'historical', source: 'icc',
    ball: fixture.seed.balls + fixture.deliveries.length, ...fixture.result});
  simulateAfter('result');
  return envelopes;
}

export function readFrames(envelopes) {
  let stream = initialStream();
  return Array.from(envelopes, (event, position) => {
    const previous = stream;
    const result = reduceEvent(stream, event);
    stream = result.stream;
    return {id: event?.replayEnvelope ?? event?.id ?? `rejected-${position}`, event, position, previous, stream, reason: result.reason};
  });
}

export const frames = readFrames(localEnvelopes());
const byId = new Map(frames.map(frame => [frame.id, frame]));
export const frameFor = id => byId.get(id);
