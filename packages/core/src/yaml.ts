/**
 * Reads the part of YAML that pnpm and Yarn write into their lock files. It refuses everything
 * else: a line it understood differently than the package manager could hide a package.
 */
export type Yaml = string | Yaml[] | YamlMap;
export type YamlMap = Map<string, Yaml>;

const QUOTED = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/;
/** Characters that mean something else at the start of a plain value. */
const SPECIAL = /^[&*!|>%@`"'#{}[\],]/;
const BLOCK_TEXT = /^[|>][-+]?\d?$/;

/** The documents of a file, usually one. */
export function parseYaml(text: string): YamlMap[] {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\r|\n/);
  const documents: { from: number; lines: string[] }[] = [{ from: 0, lines: [] }];
  lines.forEach((line, i) => {
    if (line === "---") documents.push({ from: i + 1, lines: [] });
    else documents.at(-1)!.lines.push(line);
  });
  return documents.map((document) => new Reader(document.lines, document.from).document());
}

class Reader {
  #at = 0;

  constructor(
    readonly lines: string[],
    readonly from: number,
  ) {}

  document(): YamlMap {
    const value = this.#next() ? this.#block(0) : new Map();
    if (this.#next() || !(value instanceof Map)) this.#refuse();
    return value;
  }

  #refuse(): never {
    throw new Error(`Line ${this.from + this.#at + 1} cannot be read`);
  }

  /** The next line that says something, with its indent. */
  #next(): { indent: number; text: string } | null {
    for (; this.#at < this.lines.length; this.#at++) {
      const line = this.lines[this.#at]!;
      if (/[\u0000-\u001f\u007f]/.test(line)) this.#refuse();
      const text = line.trimStart();
      if (text && !text.startsWith("#")) return { indent: line.length - text.length, text };
    }
    return null;
  }

  #block(indent: number): Yaml {
    const first = this.#next()!;
    if (first.indent !== indent) this.#refuse();
    return /^- /.test(first.text) ? this.#list(indent) : this.#map(indent);
  }

  #list(indent: number): Yaml[] {
    const items: Yaml[] = [];
    for (let line = this.#next(); line?.indent === indent && /^- /.test(line.text); line = this.#next()) {
      items.push(this.#inline(line.text.slice(2).trim()));
      this.#at++;
    }
    return items;
  }

  #map(indent: number): YamlMap {
    const map: YamlMap = new Map();
    for (let line = this.#next(); line && line.indent >= indent; line = this.#next()) {
      if (line.indent > indent) this.#refuse();
      const { key, rest } = this.#key(line.text, indent);
      if (map.has(key)) this.#refuse();
      map.set(key, this.#value(rest, indent));
    }
    return map;
  }

  /** Reads a key and leaves the reader on the line of its value. */
  #key(text: string, indent: number): { key: string; rest: string } {
    // YAML writes a key of more than 1,024 characters on a line of its own.
    if (text.startsWith("? ")) {
      const key = this.#inline(text.slice(2).trim());
      this.#at++;
      const line = this.#next();
      if (typeof key !== "string" || line?.indent !== indent || !/^:( |$)/.test(line.text)) this.#refuse();
      const nested = line.text.slice(2).trim();
      if (nested) this.lines[this.#at] = " ".repeat(indent + 2) + nested;
      else this.#at++;
      return { key, rest: "" };
    }
    const quoted = QUOTED.exec(text)?.[0];
    const end = quoted ? quoted.length : text.search(/:(?: |$)/);
    if (end < 1 || !/^:( |$)/.test(text.slice(end))) this.#refuse();
    const key = this.#scalar(text.slice(0, end));
    const rest = text.slice(end + 1).trim();
    // A nested value starts on the next line, all others are read from this one.
    if (!rest) this.#at++;
    return { key, rest };
  }

  #value(rest: string, indent: number): Yaml {
    if (!rest) {
      const line = this.#next();
      if (line && line.indent > indent) return this.#block(line.indent);
      return line?.indent === indent && line.text.startsWith("- ") ? this.#list(indent) : "";
    }
    if (BLOCK_TEXT.test(rest)) return this.#blockText(indent);
    const value = this.#inline(rest);
    this.#at++;
    return value;
  }

  #blockText(indent: number): string {
    const from = ++this.#at;
    const inside = (line: string) => !line.trim() || line.length - line.trimStart().length > indent;
    while (this.#at < this.lines.length && inside(this.lines[this.#at]!)) this.#at++;
    return this.lines.slice(from, this.#at).join("\n");
  }

  /** A value on one line: a text, `[a, b]` or `{a: b}`. */
  #inline(text: string): Yaml {
    if (!/^[[{]/.test(text)) return this.#scalar(text);
    let rest = text;
    const skip = (mark: string) => {
      if (!rest.startsWith(mark)) this.#refuse();
      rest = rest.slice(mark.length).trimStart();
    };
    const take = (pattern: RegExp) => {
      const found = (QUOTED.exec(rest) ?? pattern.exec(rest))?.[0];
      if (!found) this.#refuse();
      rest = rest.slice(found.length).trimStart();
      return this.#scalar(found.trim());
    };
    const read = (): Yaml => {
      if (rest.startsWith("[")) {
        const items: Yaml[] = [];
        for (skip("["); !rest.startsWith("]"); ) {
          items.push(read());
          if (!rest.startsWith("]")) skip(",");
        }
        skip("]");
        return items;
      }
      if (rest.startsWith("{")) {
        const map: YamlMap = new Map();
        for (skip("{"); !rest.startsWith("}"); ) {
          const key = take(/^(?:[^:,[\]{}]|:(?! ))+/);
          if (map.has(key)) this.#refuse();
          skip(":");
          map.set(key, read());
          if (!rest.startsWith("}")) skip(",");
        }
        skip("}");
        return map;
      }
      return take(/^[^,[\]{}]+/);
    };
    const value = read();
    if (rest) this.#refuse();
    return value;
  }

  #scalar(text: string): string {
    const quoted = QUOTED.exec(text)?.[0];
    if (quoted) {
      if (quoted !== text) this.#refuse();
      if (text.startsWith("'")) return text.slice(1, -1).replaceAll("''", "'");
      try {
        return JSON.parse(text) as string;
      } catch {
        this.#refuse();
      }
    }
    if (!text || SPECIAL.test(text) || /^[-?:] |: |:$| #/.test(text)) this.#refuse();
    return text;
  }
}
