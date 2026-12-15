import { writeFile } from 'node:fs/promises';
import { moments } from './src/replay.mjs';
import { fanGuide } from './src/fan-guide.mjs';

const key = process.env.OPENAI_API_KEY;
const model = process.env.GUIDE_OPENAI_MODEL || 'gpt-6-luna';
async function ask(instructions, evidence) {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, store: false, instructions, input: JSON.stringify(evidence),
      max_output_tokens: 512, reasoning: { effort: 'low' }, text: { format: { type: 'json_object' } } }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error('OpenAI HTTP ' + response.status);
  const body = await response.json();
  if (body.status !== 'completed') throw new Error('Incomplete response');
  return JSON.parse(body.output.flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join(''));
}

const approved = {};
const questionCount = moments.reduce((sum, moment) => sum + Object.keys(fanGuide(moment)).length, 0);
if (key) {
  for (const moment of moments) {
    const evidence = fanGuide(moment);
    try {
      const drafts = await ask('Write a friendly plain-English answer for each question from an Australian fan. Use only the supplied facts for that question. Preserve numbers. Return JSON mapping the exact questions to one or two short sentences each.', evidence);
      const verdicts = await ask('Independently check each draft against its supplied evidence. Try to find a qualifying outcome that contradicts it. Reject incorrect arithmetic, wrong rooting advice, future results absent from evidence, and unclear jargon. Return JSON mapping each question to {approved:boolean,reason:string}.', { evidence, drafts });
      for (const question of Object.keys(evidence)) {
        if (verdicts[question]?.approved === true && verdicts[question]?.reason?.trim() && typeof drafts[question] === 'string' && drafts[question].trim() && drafts[question].length <= 320) {
          (approved[moment.id] ??= {})[question] = drafts[question];
        }
      }
    } catch (error) {
      console.warn('Using match facts for', moment.id, error instanceof SyntaxError ? 'invalid JSON' : error.message);
      if (/HTTP (401|403|404|429)/.test(error.message)) break;
    }
  }
}
await writeFile('dist/fan-guide.json', JSON.stringify(approved));
console.log('Fan guide:', Object.values(approved).reduce((n, answers) => n + Object.keys(answers).length, 0), 'approved OpenAI answers of', questionCount);
