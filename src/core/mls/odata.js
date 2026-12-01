// A small OData $filter parser. Used two ways:
//  1. to turn an MLS saved search (RESO SavedSearch.SearchQuery, OData syntax)
//     into AgentMatch criteria, and
//  2. by the mock MLS server to evaluate $filter queries.

const KEYWORDS = new Set(['and', 'or', 'not', 'eq', 'ne', 'gt', 'ge', 'lt', 'le', 'in', 'has']);

export function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(' || ch === ')' || ch === ',') { tokens.push({ t: ch }); i++; continue; }
    if (ch === "'") {
      let s = '';
      i++;
      while (i < src.length) {
        if (src[i] === "'" && src[i + 1] === "'") { s += "'"; i += 2; continue; }
        if (src[i] === "'") break;
        s += src[i++];
      }
      if (src[i] !== "'") throw new Error('Unterminated string literal');
      i++;
      tokens.push({ t: 'lit', v: s });
      continue;
    }
    const dt = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?/.exec(src.slice(i));
    if (dt) { tokens.push({ t: 'lit', v: dt[0], date: true }); i += dt[0].length; continue; }
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num) { tokens.push({ t: 'lit', v: Number(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][\w./]*/.exec(src.slice(i));
    if (id) {
      const word = id[0];
      i += word.length;
      // typed literal such as geography'POINT(1 2)' or Enum.Type'Value'
      if (src[i] === "'") {
        const end = src.indexOf("'", i + 1);
        if (end < 0) throw new Error('Unterminated typed literal');
        tokens.push({ t: 'lit', v: src.slice(i + 1, end), typed: word });
        i = end + 1;
        continue;
      }
      const lower = word.toLowerCase();
      if (lower === 'true' || lower === 'false') tokens.push({ t: 'lit', v: lower === 'true' });
      else if (lower === 'null') tokens.push({ t: 'lit', v: null });
      else if (KEYWORDS.has(lower)) tokens.push({ t: lower });
      else tokens.push({ t: 'id', v: word });
      continue;
    }
    throw new Error(`Unexpected character "${ch}" at ${i}`);
  }
  return tokens;
}

export function parseFilter(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const expect = (t) => {
    const tok = next();
    if (!tok || tok.t !== t) throw new Error(`Expected "${t}"`);
    return tok;
  };

  function primary() {
    const tok = next();
    if (!tok) throw new Error('Unexpected end of filter');
    if (tok.t === '(') {
      const e = orExpr();
      expect(')');
      return e;
    }
    if (tok.t === 'not') return { type: 'not', expr: primary() };
    if (tok.t === 'lit') return { type: 'lit', value: tok.v, date: tok.date };
    if (tok.t === 'id') {
      if (peek()?.t === '(') {
        next();
        const args = [];
        if (peek()?.t !== ')') {
          args.push(orExpr());
          while (peek()?.t === ',') { next(); args.push(orExpr()); }
        }
        expect(')');
        return { type: 'call', name: tok.v.toLowerCase(), args };
      }
      return { type: 'field', name: tok.v };
    }
    throw new Error(`Unexpected token "${tok.t}"`);
  }

  function comparison() {
    const left = primary();
    const op = peek()?.t;
    if (['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'has'].includes(op)) {
      next();
      return { type: 'cmp', op, left, right: primary() };
    }
    if (op === 'in') {
      next();
      expect('(');
      const values = [primary()];
      while (peek()?.t === ',') { next(); values.push(primary()); }
      expect(')');
      return { type: 'in', left, values };
    }
    return left;
  }

  function andExpr() {
    let e = comparison();
    while (peek()?.t === 'and') { next(); e = { type: 'and', left: e, right: comparison() }; }
    return e;
  }

  function orExpr() {
    let e = andExpr();
    while (peek()?.t === 'or') { next(); e = { type: 'or', left: e, right: andExpr() }; }
    return e;
  }

  const ast = orExpr();
  if (pos < tokens.length) throw new Error(`Unexpected trailing token "${tokens[pos].t}"`);
  return ast;
}

// ---------- evaluation (mock MLS) ----------
function value(node, rec) {
  switch (node.type) {
    case 'lit': return node.value;
    case 'field': return node.name.split('/').reduce((o, k) => (o == null ? o : o[k]), rec);
    case 'call': {
      const a = node.args.map((n) => value(n, rec));
      const s = (v) => String(v ?? '').toLowerCase();
      switch (node.name) {
        case 'tolower': return a[0] == null ? a[0] : String(a[0]).toLowerCase();
        case 'toupper': return a[0] == null ? a[0] : String(a[0]).toUpperCase();
        case 'contains': return s(a[0]).includes(s(a[1]));
        case 'startswith': return s(a[0]).startsWith(s(a[1]));
        case 'endswith': return s(a[0]).endsWith(s(a[1]));
        default: throw new Error(`Unsupported function ${node.name}`);
      }
    }
    default: return evaluateFilter(node, rec);
  }
}

function compare(a, b) {
  if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d{2}-\d{2}/.test(a) && /^\d{4}-\d{2}-\d{2}/.test(b)) {
    return Date.parse(a) - Date.parse(b);
  }
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function evaluateFilter(node, rec) {
  switch (node.type) {
    case 'and': return !!(evaluateFilter(node.left, rec) && evaluateFilter(node.right, rec));
    case 'or': return !!(evaluateFilter(node.left, rec) || evaluateFilter(node.right, rec));
    case 'not': return !evaluateFilter(node.expr, rec);
    case 'in': {
      const v = value(node.left, rec);
      return node.values.some((n) => value(n, rec) === v);
    }
    case 'cmp': {
      const a = value(node.left, rec);
      const b = value(node.right, rec);
      if (node.op === 'eq') return a === b || (a != null && b != null && compare(a, b) === 0);
      if (node.op === 'ne') return !(a === b || (a != null && b != null && compare(a, b) === 0));
      if (node.op === 'has') return Array.isArray(a) ? a.includes(b) : String(a ?? '').split(',').includes(b);
      if (a == null || b == null) return false;
      const c = compare(a, b);
      return { gt: c > 0, ge: c >= 0, lt: c < 0, le: c <= 0 }[node.op];
    }
    default: return !!value(node, rec);
  }
}

// ---------- saved search -> criteria ----------
const FEATURE_FIELDS = {
  PoolPrivateYN: 'pool', GarageYN: 'garage', AttachedGarageYN: 'garage', WaterfrontYN: 'waterfront',
  FireplaceYN: 'fireplace', ViewYN: 'view', CoolingYN: 'cooling', BasementYN: 'basement',
  NewConstructionYN: 'newConstruction',
};
const LOCATION_FIELDS = { City: 'city', PostalCode: 'postalCode', StateOrProvince: 'state', Country: 'country', CountyOrParish: 'county' };

/**
 * Best-effort translation of an OData saved-search filter into criteria.
 * Unknown clauses are reported in `ignored` rather than failing, because
 * every MLS vendor adds its own fields.
 */
export function filterToCriteria(src, { country, currency, areaUnit } = {}) {
  const ast = parseFilter(src);
  const loc = { city: [], postalCode: [], state: [], country: [], county: [] };
  const c = { mustHave: [], propertyTypes: [], statuses: [] };
  const ignored = [];

  const lit = (n) => (n.type === 'lit' ? n.value : undefined);
  const setMin = (obj, key, v, op) => { obj[key] = op === 'gt' && Number.isInteger(v) ? v + 1 : v; };

  function onCompare(field, op, v) {
    if (LOCATION_FIELDS[field] && op === 'eq') { loc[LOCATION_FIELDS[field]].push(String(v)); return; }
    if (FEATURE_FIELDS[field] && op === 'eq' && v === true) { c.mustHave.push(FEATURE_FIELDS[field]); return; }
    const lower = op === 'ge' || op === 'gt';
    const upper = op === 'le' || op === 'lt';
    switch (field) {
      case 'ListPrice':
        c.price ??= { currency };
        if (lower) c.price.min = v; else if (upper) c.price.max = v; else if (op === 'eq') c.price.min = c.price.max = v;
        return;
      case 'BedroomsTotal':
        if (lower) return setMin(c, 'bedsMin', v, op);
        break;
      case 'BathroomsTotalInteger': case 'BathroomsTotalDecimal': case 'BathroomsFull':
        if (lower) return setMin(c, 'bathsMin', v, op);
        break;
      case 'LivingArea': case 'BuildingAreaTotal':
        c.area ??= { unit: areaUnit };
        if (lower) c.area.min = v; else if (upper) c.area.max = v;
        return;
      case 'LotSizeSquareFeet': if (lower) { c.lot = { min: v, unit: 'sqft' }; return; } break;
      case 'LotSizeAcres': if (lower) { c.lot = { min: v, unit: 'acres' }; return; } break;
      case 'LotSizeArea': if (lower) { c.lot = { min: v, unit: areaUnit }; return; } break;
      case 'YearBuilt': if (lower) return setMin(c, 'yearBuiltMin', v, op); break;
      case 'PropertyType': case 'PropertySubType': if (op === 'eq') { c.propertyTypes.push(String(v)); return; } break;
      case 'StandardStatus': case 'MlsStatus': if (op === 'eq') { c.statuses.push(String(v)); return; } break;
      default: break;
    }
    ignored.push(`${field} ${op} ${v}`);
  }

  function walk(n) {
    if (n.type === 'and' || n.type === 'or') { walk(n.left); walk(n.right); return; }
    if (n.type === 'cmp' && n.left.type === 'field' && n.right.type === 'lit') { onCompare(n.left.name, n.op, lit(n.right)); return; }
    if (n.type === 'in' && n.left.type === 'field') { for (const v of n.values) onCompare(n.left.name, 'eq', lit(v)); return; }
    ignored.push(n.type === 'call' ? `${n.name}(...)` : n.type);
  }
  walk(ast);

  const countries = loc.country.length ? loc.country : [country].filter(Boolean);
  const base = (extra) => countries.length ? countries.map((ct) => ({ country: ct, ...extra })) : [extra];
  const state = loc.state.length === 1 ? { state: loc.state[0] } : {};
  const locations = [
    ...loc.city.flatMap((city) => base({ ...state, city })),
    ...loc.postalCode.flatMap((postalCode) => base({ postalCode })),
    ...loc.county.flatMap((county) => base({ ...state, county })),
  ];
  if (!locations.length) locations.push(...(loc.state.length ? loc.state.flatMap((s) => base({ state: s })) : base({})));
  c.locations = locations.filter((l) => Object.keys(l).length);

  for (const k of ['mustHave', 'propertyTypes', 'statuses']) if (!c[k].length) delete c[k];
  return { criteria: c, ignored };
}
