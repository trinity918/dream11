import {createInsightHarness} from '../server/insight-harness.mjs';

const explain = createInsightHarness();

export async function respondToInsight(body, harness = explain) {
  if (!body || typeof body !== 'object' || Object.keys(body).sort().join(',') !== 'checkpoint,team' ||
      typeof body.checkpoint !== 'string' || typeof body.team !== 'string') {
    return {status: 400, body: {error: 'Expected a checkpoint and fan cohort.'}};
  }
  const result = await harness(body.checkpoint, body.team);
  return result ? {status: 200, body: result} : {status: 400, body: {error: 'Checkpoint is not eligible for enrichment.'}};
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return req.body.length <= 1024 && JSON.parse(req.body);
  let contents = '';
  for await (const chunk of req) {
    contents += chunk;
    if (contents.length > 1024) return null;
  }
  return JSON.parse(contents);
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, body) => {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(405, {error: 'Use POST.'});
  }
  if (req.headers?.['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return send(415, {error: 'Use application/json.'});
  }
  let body;
  try {
    body = await readBody(req);
  } catch {
    return send(400, {error: 'Invalid JSON.'});
  }
  const result = await respondToInsight(body);
  return send(result.status, result.body);
}
