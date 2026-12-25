// Just enough wikitext reading to lift squad and auction tables out of English Wikipedia
// pages: tables with row/column spans, links, and the handful of templates those pages use.
// Pure functions; the text they receive is data and is never executed.

/** Drops references, footnotes and comments, which carry no table data. */
export function stripNoise(wikitext) {
  let text = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '');
  text = removeTemplates(text, (name) => /^(efn|efn-lg|refn|sfn|ref\.?|citation needed|cn|bsn|better source needed)$/i.test(name));
  return text;
}

/** Splits `text` on `sep` at nesting depth zero of {{ }} and [[ ]]. */
export function splitTopLevel(text, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const two = text.slice(i, i + 2);
    if (two === '{{' || two === '[[') {
      depth += 1;
      i += 1;
    } else if (two === '}}' || two === ']]') {
      depth = Math.max(0, depth - 1);
      i += 1;
    } else if (depth === 0 && text.startsWith(sep, i)) {
      parts.push(text.slice(start, i));
      start = i + sep.length;
      i += sep.length - 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Finds top-level {{templates}} in `text`: [{ start, end, name, args: string[], named: Record<string,string> }]. */
export function findTemplates(text) {
  const found = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{{', i);
    if (open === -1) break;
    let depth = 0;
    let j = open;
    let end = -1;
    while (j < text.length) {
      if (text.startsWith('{{', j)) {
        depth += 1;
        j += 2;
      } else if (text.startsWith('}}', j)) {
        depth -= 1;
        j += 2;
        if (depth === 0) {
          end = j;
          break;
        }
      } else {
        j += 1;
      }
    }
    if (end === -1) break;
    const parts = splitTopLevel(text.slice(open + 2, end - 2), '|');
    const name = parts[0].trim();
    const args = [];
    const named = {};
    for (const part of parts.slice(1)) {
      const eq = part.indexOf('=');
      const key = eq === -1 ? '' : part.slice(0, eq).trim();
      if (eq !== -1 && /^[A-Za-z_][\w .-]*$/.test(key) && !part.slice(0, eq).includes('[[')) named[key.toLowerCase()] = part.slice(eq + 1).trim();
      else args.push(part.trim());
    }
    found.push({ start: open, end, name, args, named });
    i = end;
  }
  return found;
}

/** Like findTemplates, but also returns templates nested inside other templates (outermost first). */
export function findTemplatesDeep(text, depth = 0) {
  const out = [];
  for (const t of findTemplates(text)) {
    out.push(t);
    if (depth < 6) out.push(...findTemplatesDeep(text.slice(t.start + 2, t.end - 2), depth + 1));
  }
  return out;
}

function removeTemplates(text, shouldRemove) {
  let out = '';
  let cursor = 0;
  for (const t of findTemplates(text)) {
    out += text.slice(cursor, t.start);
    if (!shouldRemove(t.name)) out += text.slice(t.start, t.end);
    cursor = t.end;
  }
  return out + text.slice(cursor);
}

/** Money templates on the IPL pages, in lakhs of rupees: {{INRConvert|18|c}} is 1800, {{INRConvert|75|l}} is 75. */
export function lakhsOf(cell) {
  for (const t of findTemplates(cell)) {
    if (!/^inr\s?convert$/i.test(t.name)) continue;
    const amount = Number(String(t.args[0] ?? '').replace(/,/g, ''));
    if (!Number.isFinite(amount)) continue;
    const unit = (t.args[1] ?? '').toLowerCase();
    const factor = unit === 'c' ? 100 : unit === 'l' || unit === 'k' ? (unit === 'k' ? 0.01 : 1) : 1e-5;
    return Math.round(amount * factor * 100) / 100;
  }
  return null;
}

/** {{Birth date and age2|2026|3|28|2004|11|6|df=y}} and friends, as an ISO date. */
export function dateOf(cell) {
  for (const t of findTemplates(cell)) {
    const nums = t.args.map((a) => Number(a)).filter((n) => Number.isInteger(n));
    const pad = (n) => String(n).padStart(2, '0');
    if (/^birth date and age2$/i.test(t.name) && nums.length >= 6) return `${nums[3]}-${pad(nums[4])}-${pad(nums[5])}`;
    if (/^(birth date|birth date and age|bda|dob)$/i.test(t.name) && nums.length >= 3) return `${nums[0]}-${pad(nums[1])}-${pad(nums[2])}`;
  }
  return '';
}

/** The article a cell points at, from {{sortname}} or the first [[link]]; '' when it links nowhere. */
export function linkOf(cell) {
  for (const t of findTemplates(cell)) {
    if (!/^sortname$/i.test(t.name)) continue;
    if (t.named.nolink) return '';
    if (t.args[2]) return t.args[2];
    const plain = `${t.args[0] ?? ''} ${t.args[1] ?? ''}`.trim();
    return t.named.dab ? `${plain} (${t.named.dab})` : plain;
  }
  const m = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/.exec(cell);
  return m ? m[1].trim().replace(/_/g, ' ') : '';
}

/** Readable text of a cell: links and templates reduced to what the reader sees. */
export function textOf(cell) {
  let text = cell;
  for (let pass = 0; pass < 4; pass += 1) {
    const templates = findTemplates(text);
    if (templates.length === 0) break;
    let out = '';
    let cursor = 0;
    for (const t of templates) {
      out += text.slice(cursor, t.start) + renderTemplate(t);
      cursor = t.end;
    }
    text = out + text.slice(cursor);
  }
  return text
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderTemplate(t) {
  const name = t.name.toLowerCase();
  if (name === 'sortname') return `${t.args[0] ?? ''} ${t.args[1] ?? ''}`.trim();
  if (name === 'cr' || name === 'cr-rt' || name === 'flagicon' || name === 'flag' || name === 'cricon') return t.args[0] ?? '';
  if (name === 'n/a' || name === 'na' || name === 'n/a2') return '';
  if (name === 'dagger' || name === '†') return '†';
  if (name === 'abbr' || name === 'tooltip' || name === 'nowrap' || name === 'small' || name === 'sort') return t.args[name === 'sort' ? 1 : 0] ?? '';
  if (name === 'nbsp' || name === 'spaces') return ' ';
  if (name === 'inr') return '₹';
  if (name === 'inrconvert' || name === 'inr convert') return `${t.args[0] ?? ''}${t.args[1] ?? ''}`;
  if (/^birth date/.test(name) || name === 'bda' || name === 'start date' || name === 'end date' || name === 'dts') return dateOf(`{{${t.name}|${t.args.join('|')}}}`) || t.args.join('-');
  if (name === 'hs' || name === 'sortkey') return '';
  return '';
}

const isBold = (cell) => /'''/.test(cell);

function cellAttributes(raw) {
  // A cell may start with attributes: `rowspan="2" | text`. The bar inside links/templates does not count.
  const parts = splitTopLevel(raw, '|');
  const attrs = parts.length > 1 ? removeTemplates(parts[0], () => true) : '';
  if (parts.length > 1 && /^[\s\w\-:;="'#%.,()]*$/.test(attrs) && /=/.test(attrs)) {
    const span = (key) => Number(new RegExp(`${key}\\s*=\\s*"?(\\d+)`, 'i').exec(attrs)?.[1] ?? 1);
    return { text: parts.slice(1).join('|').trim(), rowspan: span('rowspan'), colspan: span('colspan') };
  }
  // Attributes with no content after them (the content follows on the next lines, or there is none).
  // Editors also write `colspan="3" {{N/A}}` without the bar; that is an empty cell too.
  if (/^\s*(?:[a-z-]+\s*=\s*"[^"]*"\s*)+(?:\{\{\s*n\/?a\d?\s*\}\})?\s*$/i.test(raw)) {
    const span = (key) => Number(new RegExp(`${key}\\s*=\\s*"?(\\d+)`, 'i').exec(raw)?.[1] ?? 1);
    return { text: '', rowspan: span('rowspan'), colspan: span('colspan') };
  }
  return { text: raw.trim(), rowspan: 1, colspan: 1 };
}

/**
 * Every {| table |} in the page, with spans expanded into a full grid.
 * @returns {{ section: string, caption: string, headers: string[], rows: { cells: string[], bold: boolean[] }[] }[]}
 */
export function parseTables(wikitext) {
  const text = stripNoise(wikitext);
  const lines = text.split('\n');
  const tables = [];
  let section = '';
  let table = null;
  /** @type {{ text: string, header: boolean, rowspan: number, colspan: number }[][]} */
  let rawRows = [];
  let current = null;

  const pushCells = (line, header) => {
    const body = line.slice(1);
    const pieces = header ? splitTopLevel(body, '!!').flatMap((p) => splitTopLevel(p, '||')) : splitTopLevel(body, '||');
    for (const piece of pieces) {
      if (!current) {
        current = [];
        rawRows.push(current);
      }
      current.push({ ...cellAttributes(piece), header });
    }
  };

  const finish = () => {
    if (!table) return;
    // Expand rowspan/colspan into a rectangular grid.
    const grid = [];
    const carry = [];
    for (const raw of rawRows) {
      if (raw.length === 0) continue;
      const row = [];
      let col = 0;
      const place = (cell) => {
        while (carry[col]?.left > 0) {
          row[col] = carry[col].cell;
          carry[col].left -= 1;
          col += 1;
        }
        for (let c = 0; c < cell.colspan; c += 1) {
          row[col] = cell;
          if (cell.rowspan > 1) carry[col] = { cell, left: cell.rowspan - 1 };
          col += 1;
        }
      };
      raw.forEach(place);
      while (carry[col]?.left > 0) {
        row[col] = carry[col].cell;
        carry[col].left -= 1;
        col += 1;
      }
      grid.push(row);
    }
    const headerRows = [];
    while (grid.length > 0 && grid[0].every((c) => c.header)) headerRows.push(grid.shift());
    const width = Math.max(0, ...headerRows.map((r) => r.length), ...grid.map((r) => r.length));
    const headers = [];
    for (let c = 0; c < width; c += 1) {
      const names = [];
      for (const r of headerRows) {
        const name = r[c] ? textOf(r[c].text) : '';
        if (name && names[names.length - 1] !== name) names.push(name);
      }
      headers.push(names.join(' / '));
    }
    table.headers = headers;
    table.rows = grid.map((r) => ({ cells: r.map((c) => c.text), bold: r.map((c) => isBold(c.text)) }));
    tables.push(table);
    table = null;
    rawRows = [];
    current = null;
  };

  for (const lineRaw of lines) {
    const line = lineRaw.trimEnd();
    const heading = /^(={2,})\s*(.*?)\s*\1\s*$/.exec(line.trim());
    if (heading && !table) {
      section = textOf(heading[2]);
      continue;
    }
    const trimmed = line.trimStart();
    if (trimmed.startsWith('{|')) {
      finish();
      table = { section, caption: '', headers: [], rows: [] };
      rawRows = [];
      current = null;
    } else if (!table) {
      continue;
    } else if (trimmed.startsWith('|}')) {
      finish();
    } else if (trimmed.startsWith('|+')) {
      const cap = cellAttributes(trimmed.slice(2));
      table.caption = textOf(cap.text);
    } else if (trimmed.startsWith('|-')) {
      current = null;
    } else if (trimmed.startsWith('!')) {
      pushCells(trimmed, true);
    } else if (trimmed.startsWith('|')) {
      pushCells(trimmed, false);
    } else if (current && current.length > 0 && trimmed) {
      current[current.length - 1].text += `\n${trimmed}`;
    }
  }
  finish();
  return tables;
}
