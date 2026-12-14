// Writes a reply body and asks the model to fix it when it breaks the writing rules.
import { askJson } from './llm.js';
import { findStyleProblems } from './writing.js';

const EXTRA_RULES = ' Write full sentences with normal punctuation. Do not use the phrases "let me know" or "I hope this finds you well".';

export async function writeReplyBody({ system, user, temperature = 0.4 }) {
  const sys = `${system}${EXTRA_RULES}`;
  let { data } = await askJson({ system: sys, user, temperature });
  let problems = findStyleProblems(data.body);
  for (let attempt = 0; attempt < 2 && problems.length; attempt += 1) {
    ({ data } = await askJson({
      system: sys,
      user: `${user}\n\nYour last draft broke these rules: ${problems.join(', ')}. Write it again without them.\nLast draft:\n${JSON.stringify(data)}`,
      temperature: 0.3,
    }));
    problems = findStyleProblems(data.body);
  }
  return String(data.body || '').trim();
}
