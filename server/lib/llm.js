// Language model access: Groq first, Gemini when Groq fails or hits its limit.
import Groq from 'groq-sdk';
import { GoogleGenAI } from '@google/genai';
import config from './config.js';

let groq = null;
let gemini = null;
if (config.ai.groqKey) groq = new Groq({ apiKey: config.ai.groqKey });
if (config.ai.geminiKey) gemini = new GoogleGenAI({ apiKey: config.ai.geminiKey });

// Tests can swap the model out with setTestModel(fn).
let testModel = null;
export function setTestModel(fn) {
  testModel = fn;
}

function parseJson(text) {
  const cleaned = String(text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('The model did not return valid JSON');
  }
}

async function callGroq(system, user, temperature) {
  const isReasoning = config.ai.groqModel.startsWith('openai/gpt-oss');
  const base = {
    model: config.ai.groqModel,
    temperature,
    ...(isReasoning ? { reasoning_effort: 'low', include_reasoning: false } : {}),
    messages: [
      { role: 'system', content: `${system}\nReply with one JSON object only.` },
      { role: 'user', content: user },
    ],
  };
  try {
    const res = await groq.chat.completions.create({ ...base, response_format: { type: 'json_object' } });
    return res.choices[0].message.content;
  } catch (err) {
    // Some models do not take JSON mode; ask again without it and parse the text.
    if (err.status !== 400) throw err;
    const res = await groq.chat.completions.create(base);
    return res.choices[0].message.content;
  }
}

async function callGemini(system, user, temperature) {
  const res = await gemini.models.generateContent({
    model: config.ai.geminiModel,
    contents: user,
    config: { systemInstruction: system, temperature, responseMimeType: 'application/json' },
  });
  return res.text;
}

/**
 * Ask the model for a JSON object.
 * @returns {Promise<{data: object, provider: string}>}
 */
export async function askJson({ system, user, temperature = 0.4 }) {
  if (testModel) return { data: await testModel({ system, user }), provider: 'test' };
  const errors = [];
  if (groq) {
    try {
      return { data: parseJson(await callGroq(system, user, temperature)), provider: 'groq' };
    } catch (err) {
      errors.push(`Groq: ${err.message}`);
    }
  }
  if (gemini) {
    try {
      return { data: parseJson(await callGemini(system, user, temperature)), provider: 'gemini' };
    } catch (err) {
      errors.push(`Gemini: ${err.message}`);
    }
  }
  if (!groq && !gemini) throw new Error('No language model key is set. Add GROQ_API_KEY or GEMINI_API_KEY to .env.');
  throw new Error(errors.join(' | '));
}

export function aiReady() {
  return Boolean(testModel || groq || gemini);
}
