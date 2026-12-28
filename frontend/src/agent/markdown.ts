export type Inline =
  | { type: "text"; text: string }
  | { type: "br" }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "del"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type Align = "left" | "center" | "right" | null;

export type ListItem = {
  children: Inline[];
  checked?: boolean;
};

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "code"; lang: string; code: string }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "quote"; blocks: Block[] }
  | {
      type: "table";
      aligns: Align[];
      head: Inline[][];
      rows: Inline[][][];
    }
  | { type: "hr" };

const ESCAPABLE = /[\\`*_{}\[\]()#+\-.!~>|]/;

function isSafeHref(raw: string): string | null {
  const url = raw.trim();
  if (/^(https?:\/\/|mailto:)/i.test(url)) return url;
  if (/^\/(?!\/)/.test(url) || url.startsWith("#")) return url;
  return null;
}

function pushText(out: Inline[], text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === "text") last.text += text;
  else out.push({ type: "text", text });
}

function findClosing(text: string, needle: string, from: number): number {
  let index = from;
  while (index < text.length) {
    const found = text.indexOf(needle, index);
    if (found < 0) return -1;
    if (needle.length === 1 && found > 0 && text[found - 1] === "\\") {
      index = found + 1;
      continue;
    }
    if (needle.length === 2 && text[found - 1] === "\\") {
      index = found + 1;
      continue;
    }
    return found;
  }
  return -1;
}

/** Parse inline markdown into typed tokens; HTML is never interpreted. */
export function parseInline(source: string): Inline[] {
  const text = source || "";
  const out: Inline[] = [];
  let i = 0;
  const flushText = (value: string) => pushText(out, value);
  let buffer = "";
  const flush = () => {
    flushText(buffer);
    buffer = "";
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length && ESCAPABLE.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "\n") {
      flush();
      out.push({ type: "br" });
      i++;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run++;
      const marker = "`".repeat(run);
      const close = text.indexOf(marker, i + run);
      if (close >= 0) {
        flush();
        let code = text.slice(i + run, close).replace(/\n/g, " ");
        if (
          code.length >= 2 &&
          code.startsWith(" ") &&
          code.endsWith(" ") &&
          code.trim().length > 0
        )
          code = code.slice(1, -1);
        out.push({ type: "code", text: code });
        i = close + run;
        continue;
      }
    }
    const pair = text.slice(i, i + 2);
    if (pair === "**" || pair === "__" || pair === "~~") {
      const close = findClosing(text, pair, i + 2);
      const inner = close > i + 2 ? text.slice(i + 2, close) : "";
      const underscoresInsideWord =
        pair === "__" &&
        ((i > 0 && /\w/.test(text[i - 1])) ||
          (close >= 0 && close + 2 < text.length && /\w/.test(text[close + 2])));
      if (inner.trim() && !underscoresInsideWord) {
        flush();
        const children = parseInline(inner);
        out.push(
          pair === "~~"
            ? { type: "del", children }
            : { type: "strong", children },
        );
        i = close + 2;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      const innerNext = text[i + 1] || "";
      const boundaryBefore = i > 0 ? text[i - 1] : "";
      if (
        innerNext &&
        !/\s/.test(innerNext) &&
        !(ch === "_" && /\w/.test(boundaryBefore))
      ) {
        let close = findClosing(text, ch, i + 1);
        while (close > 0 && /\s/.test(text[close - 1]))
          close = findClosing(text, ch, close + 1);
        if (close > i + 1) {
          const inner = text.slice(i + 1, close);
          if (ch !== "_" || !(close + 1 < text.length && /\w/.test(text[close + 1]))) {
            flush();
            out.push({ type: "em", children: parseInline(inner) });
            i = close + 1;
            continue;
          }
        }
      }
    }
    if (ch === "[") {
      const labelEnd = text.indexOf("](", i + 1);
      if (labelEnd > i) {
        const urlEnd = text.indexOf(")", labelEnd + 2);
        if (urlEnd > labelEnd) {
          const label = text.slice(i + 1, labelEnd);
          const rawTarget = text
            .slice(labelEnd + 2, urlEnd)
            .trim()
            .replace(/\s+["'(].*$/, "");
          const href = isSafeHref(rawTarget);
          if (href) {
            flush();
            out.push({ type: "link", href, children: parseInline(label) });
            i = urlEnd + 1;
            continue;
          }
        }
      }
    }
    if (
      (text.startsWith("https://", i) || text.startsWith("http://", i)) &&
      (i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]))
    ) {
      const rest = text.slice(i);
      const match = rest.match(/^https?:\/\/[^\s<>"']+/);
      if (match) {
        let url = match[0];
        while (/[),.;:!?，。；：！？]$/.test(url) && url.length > 8)
          url = url.slice(0, -1);
        if (url.length > "https://".length) {
          flush();
          out.push({
            type: "link",
            href: url,
            children: [{ type: "text", text: url }],
          });
          i += url.length;
          continue;
        }
      }
    }
    buffer += ch;
    i++;
  }
  flush();
  return out;
}

function stripIndent(line: string): string {
  return line.replace(/^\s{0,3}/, "");
}

function isFence(line: string) {
  return /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
}

function isHr(line: string) {
  return /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line);
}

function headingMatch(line: string) {
  return /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
}

function listMatch(line: string) {
  return /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
}

function splitTableRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|")) value = value.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "\\" && value[i + 1] === "|") {
      current += "|";
      i++;
    } else if (value[i] === "|") {
      cells.push(current.trim());
      current = "";
    } else current += value[i];
  }
  cells.push(current.trim());
  return cells;
}

function isTableStart(lines: string[], index: number): boolean {
  const header = lines[index];
  const delimiter = lines[index + 1];
  if (!header || !delimiter || !header.includes("|") || !delimiter.includes("|"))
    return false;
  const cells = splitTableRow(delimiter);
  return (
    cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
  );
}

function tableAlign(cell: string): Align {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index];
  if (line === undefined) return true;
  if (!line.trim()) return true;
  if (isFence(line) || isHr(line) || headingMatch(line) || listMatch(line))
    return true;
  if (/^\s{0,3}>/.test(line)) return true;
  if (isTableStart(lines, index)) return true;
  return false;
}

/** Parse block-level markdown (CommonMark-inspired subset). */
export function parseMarkdown(source: string): Block[] {
  const lines = (source || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = isFence(line);
    if (fence) {
      const marker = fence[1];
      const char = marker[0];
      const length = marker.length;
      const lang = fence[2].trim().split(/\s+/)[0].toLowerCase();
      const closePattern = new RegExp(`^\\s{0,3}${char === "`" ? "`" : "~"}{${length},}\\s*$`);
      const body: string[] = [];
      i++;
      while (i < lines.length && !closePattern.test(lines[i])) {
        body.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: "code", lang, code: body.join("\n") });
      continue;
    }
    const heading = headingMatch(line);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        children: parseInline(heading[2]),
      });
      i++;
      continue;
    }
    if (isHr(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        quoted.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i++;
      }
      blocks.push({ type: "quote", blocks: parseMarkdown(quoted.join("\n")) });
      continue;
    }
    if (isTableStart(lines, i)) {
      const delimiter = splitTableRow(lines[i + 1]);
      const aligns = delimiter.map(tableAlign);
      const head = splitTableRow(lines[i]).map((cell) => parseInline(cell));
      const columns = head.length;
      i += 2;
      const rows: Inline[][][] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        lines[i].includes("|") &&
        !startsBlockExceptTable(lines, i)
      ) {
        const cells = splitTableRow(lines[i]);
        const row: Inline[][] = [];
        for (let c = 0; c < columns; c++)
          row.push(parseInline(cells[c] ?? ""));
        rows.push(row);
        i++;
      }
      blocks.push({ type: "table", aligns, head, rows });
      continue;
    }
    if (listMatch(line)) {
      const first = listMatch(line)!;
      const baseIndent = first[1].length;
      const ordered = /\d/.test(first[2]);
      const start = ordered
        ? Number.parseInt(first[2], 10) || 1
        : 1;
      const items: { raw: string; checked?: boolean }[] = [];
      while (i < lines.length) {
        const current = lines[i];
        if (!current.trim()) break;
        const match = listMatch(current);
        if (match) {
          const indent = match[1].length;
          if (indent > baseIndent && items.length) {
            items[items.length - 1].raw += " " + match[3].trim();
          } else {
            let content = match[3].trim();
            let checked: boolean | undefined;
            const task = /^\[([ xX])\]\s+(.*)$/.exec(content);
            if (task) {
              checked = task[1].toLowerCase() === "x";
              content = task[2];
            }
            items.push({ raw: content, checked });
          }
          i++;
          continue;
        }
        if (/^\s+/.test(current) && items.length) {
          items[items.length - 1].raw += " " + current.trim();
          i++;
          continue;
        }
        break;
      }
      blocks.push({
        type: "list",
        ordered,
        start,
        items: items.map((item) => ({
          children: parseInline(item.raw),
          ...(item.checked === undefined ? {} : { checked: item.checked }),
        })),
      });
      continue;
    }
    const paragraph: string[] = [line.trim()];
    i++;
    while (i < lines.length && !startsBlock(lines, i)) {
      paragraph.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) });
  }
  return blocks;
}

function startsBlockExceptTable(lines: string[], index: number): boolean {
  const line = lines[index];
  if (!line || !line.trim()) return true;
  if (isFence(line) || isHr(line) || headingMatch(line) || listMatch(line))
    return true;
  if (/^\s{0,3}>/.test(line)) return true;
  return false;
}

const PREVIEW_CSP =
  "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; media-src data: blob:";

export const PREVIEW_HEIGHT_MESSAGE = "frame-studio-preview-height";

const PREVIEW_RESIZE_SCRIPT = `<script>(function(){function report(){try{var d=document.documentElement,b=document.body;var h=Math.ceil(Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0,b?b.offsetHeight:0));if(h>0)parent.postMessage({type:"${PREVIEW_HEIGHT_MESSAGE}",height:h},"*");}catch(e){}}if(window.ResizeObserver){try{new ResizeObserver(report).observe(document.documentElement);}catch(e){}}window.addEventListener("load",report);window.addEventListener("resize",report);setTimeout(report,60);setTimeout(report,350);})()<\/script>`;

function withPreviewResize(doc: string): string {
  if (/<\/body>/i.test(doc))
    return doc.replace(/<\/body>/i, (match) => PREVIEW_RESIZE_SCRIPT + match);
  return doc + PREVIEW_RESIZE_SCRIPT;
}

export type PreviewKind = "html" | "svg" | "css" | "js";

export function previewKind(lang: string): PreviewKind | null {
  const kind = (lang || "").trim().toLowerCase();
  if (kind === "html" || kind === "htm") return "html";
  if (kind === "svg") return "svg";
  if (kind === "css") return "css";
  if (kind === "js" || kind === "javascript" || kind === "mjs") return "js";
  return null;
}

export function canPreview(lang: string): boolean {
  return previewKind(lang) !== null;
}

const BASE_STYLE = `html,body{margin:0;padding:0;background:#fff;color:#242423;font:14px/1.7 "PingFang SC","Microsoft Yahei",system-ui,sans-serif}`;

function withCsp(html: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  if (/<head[^>]*>/i.test(html))
    return html.replace(/<head[^>]*>/i, (match) => match + meta);
  return `<!doctype html><html><head><meta charset="utf-8">${meta}</head><body>${html}</body></html>`;
}

/**
 * Build a self-contained sandboxed document for temporary code preview.
 * Preview iframes must use sandbox="allow-scripts" (never allow-same-origin).
 */
export function buildPreviewDocument(lang: string, code: string): string {
  const kind = previewKind(lang);
  const source = code || "";
  if (kind === "html") return withPreviewResize(withCsp(source));
  if (kind === "svg") {
    return withPreviewResize(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><style>${BASE_STYLE}html,body{height:100%;display:grid;place-items:center}svg{max-width:96vw;max-height:92vh}</style></head><body>${source}</body></html>`);
  }
  if (kind === "css") {
    return withPreviewResize(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><style>${BASE_STYLE}.demo{padding:20px;max-width:520px}.demo .card{border:1px solid #e3e3df;border-radius:10px;padding:14px;margin:12px 0;background:#fff}</style><style>${source.replace(/<\/style/gi, "<\\/style")}</style></head><body><main class="demo"><h1>标题示例</h1><p>这是一段用于预览样式的示例文字。</p><button>主要按钮</button><div class="card"><h2>卡片标题</h2><p>卡片内容，可在这里观察样式效果。</p></div></main></body></html>`);
  }
  if (kind === "js") {
    const safe = source.replace(/<\/script/gi, "<\\/script");
    return withPreviewResize(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><style>${BASE_STYLE}body{padding:12px}#__log{margin:10px 0 0;padding:8px;background:#f6f6f2;border-radius:8px;font:12px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap;min-height:18px}#__log:empty{display:none}</style></head><body><div id="app"></div><pre id="__log"></pre><script>(function(){var out=document.getElementById('__log');function write(kind,args){var div=document.createElement('div');div.textContent=(kind?kind+': ':'')+Array.prototype.map.call(args,function(a){try{return typeof a==='string'?a:JSON.stringify(a)}catch(e){return String(a)}}).join(' ');out.appendChild(div);}['log','info','warn','error'].forEach(function(k){var original=console[k]?console[k].bind(console):function(){};console[k]=function(){original.apply(null,arguments);write(k,arguments);};});window.addEventListener('error',function(e){write('error',[e.message]);});window.addEventListener('unhandledrejection',function(e){write('error',[String(e.reason)]);});})();</script><script type="module">${safe}</script></body></html>`);
  }
  return "";
}
