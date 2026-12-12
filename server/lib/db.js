// Data access. Uses Supabase when it is configured, otherwise a local JSON file
// in .data/ so the app can be tried on a laptop before any keys exist.
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import config from './config.js';

const TABLES = ['campaigns', 'leads', 'messages', 'meetings', 'events', 'app_state'];
const useSupabase = Boolean(config.supabase.url && config.supabase.secretKey);

let supabase = null;
if (useSupabase) {
  supabase = createClient(config.supabase.url, config.supabase.secretKey, {
    auth: { persistSession: false },
  });
}

function applyFilters(query, filter = {}) {
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) query = query.in(key, value);
    else if (value === null) query = query.is(key, null);
    else if (typeof value === 'object' && value.lte !== undefined) query = query.lte(key, value.lte);
    else if (typeof value === 'object' && value.gte !== undefined) query = query.gte(key, value.gte);
    else query = query.eq(key, value);
  }
  return query;
}

function supabaseTable(name) {
  return {
    async find(filter = {}, { order = 'created_at', ascending = true, limit, columns = '*' } = {}) {
      let q = applyFilters(supabase.from(name).select(columns), filter);
      if (order) q = q.order(order, { ascending });
      if (limit) q = q.limit(limit);
      const { data, error } = await q;
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    },
    async get(id) {
      const key = name === 'app_state' ? 'key' : 'id';
      const { data, error } = await supabase.from(name).select('*').eq(key, id).maybeSingle();
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    },
    async insert(rows) {
      const list = Array.isArray(rows) ? rows : [rows];
      if (!list.length) return [];
      const { data, error } = await supabase.from(name).insert(list).select('*');
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    },
    async update(id, patch) {
      const key = name === 'app_state' ? 'key' : 'id';
      const body = name === 'events' ? patch : { ...patch, ...(hasUpdatedAt(name) ? { updated_at: new Date().toISOString() } : {}) };
      const { data, error } = await supabase.from(name).update(body).eq(key, id).select('*').maybeSingle();
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    },
    async upsert(row) {
      const { data, error } = await supabase.from(name).upsert(row).select('*').maybeSingle();
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    },
    async remove(id) {
      const { error } = await supabase.from(name).delete().eq('id', id);
      if (error) throw new Error(`${name}: ${error.message}`);
    },
    async count(filter = {}) {
      const q = applyFilters(supabase.from(name).select('id', { count: 'exact', head: true }), filter);
      const { count, error } = await q;
      if (error) throw new Error(`${name}: ${error.message}`);
      return count || 0;
    },
  };
}

function hasUpdatedAt(name) {
  return ['campaigns', 'leads', 'app_state'].includes(name);
}

// Local file store for trying the app without Supabase.
const dataDir = path.resolve(process.cwd(), '.data');
const dataFile = path.join(dataDir, 'db.json');
let memory = null;

function loadMemory() {
  if (memory) return memory;
  try {
    memory = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  } catch {
    memory = {};
  }
  for (const t of TABLES) memory[t] ||= [];
  return memory;
}

function saveMemory() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(dataFile, JSON.stringify(memory, null, 2));
  } catch {
    // Read-only file systems (for example serverless) keep data in memory only.
  }
}

function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (value === undefined) return true;
    if (Array.isArray(value)) return value.includes(row[key]);
    if (value === null) return row[key] === null || row[key] === undefined;
    if (typeof value === 'object' && value.lte !== undefined) return row[key] != null && row[key] <= value.lte;
    if (typeof value === 'object' && value.gte !== undefined) return row[key] != null && row[key] >= value.gte;
    return row[key] === value;
  });
}

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
let eventSeq = 1;

function memoryTable(name) {
  const key = name === 'app_state' ? 'key' : 'id';
  return {
    async find(filter = {}, { order = 'created_at', ascending = true, limit, columns = '*' } = {}) {
      let rows = loadMemory()[name].filter((r) => matches(r, filter));
      if (order) {
        rows = rows.sort((a, b) => {
          const x = a[order] ?? '';
          const y = b[order] ?? '';
          return (x > y ? 1 : x < y ? -1 : 0) * (ascending ? 1 : -1);
        });
      }
      if (limit) rows = rows.slice(0, limit);
      return clone(rows);
    },
    async get(id) {
      return clone(loadMemory()[name].find((r) => r[key] === id) || null);
    },
    async insert(rows) {
      const list = (Array.isArray(rows) ? rows : [rows]).map((r) => {
        const now = new Date().toISOString();
        const row = { created_at: now, ...r };
        if (name === 'events') row.id = row.id ?? eventSeq++;
        else if (name !== 'app_state') row.id = row.id || crypto.randomUUID();
        if (hasUpdatedAt(name)) row.updated_at = now;
        return row;
      });
      loadMemory()[name].push(...list);
      saveMemory();
      return clone(list);
    },
    async update(id, patch) {
      const row = loadMemory()[name].find((r) => r[key] === id);
      if (!row) return null;
      Object.assign(row, patch, hasUpdatedAt(name) ? { updated_at: new Date().toISOString() } : {});
      saveMemory();
      return clone(row);
    },
    async upsert(row) {
      const existing = loadMemory()[name].find((r) => r[key] === row[key]);
      if (existing) return this.update(row[key], row);
      const [created] = await this.insert(row);
      return created;
    },
    async remove(id) {
      const m = loadMemory();
      m[name] = m[name].filter((r) => r[key] !== id);
      if (name === 'campaigns') {
        for (const t of ['leads', 'messages', 'meetings', 'events']) m[t] = m[t].filter((r) => r.campaign_id !== id);
      }
      saveMemory();
    },
    async count(filter = {}) {
      return loadMemory()[name].filter((r) => matches(r, filter)).length;
    },
  };
}

const make = useSupabase ? supabaseTable : memoryTable;
const db = Object.fromEntries(TABLES.map((t) => [t, make(t)]));
db.mode = useSupabase ? 'supabase' : 'local';

export async function getState(key, fallback = null) {
  const row = await db.app_state.get(key);
  return row ? row.value : fallback;
}

export async function setState(key, value) {
  await db.app_state.upsert({ key, value });
}

export default db;
