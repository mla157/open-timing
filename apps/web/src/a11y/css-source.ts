import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * A small reader for the style sheets of the app, for the tests that check layout and focus
 * rules without a browser. It understands what the sheets use: comments, nested `@media`
 * blocks, comma separated selectors and declarations. It is not a general CSS parser.
 */
export interface CssRule {
  /** The sheet, relative to `apps/web/src` with forward slashes. */
  file: string;
  /** The selector as written (all alternatives), or the at-rule of a block such as `@page`. */
  selector: string;
  /** The alternatives of a comma separated selector. */
  selectors: string[];
  /** The `@media` (and `@supports`) conditions around the rule, outermost first. */
  conditions: string[];
  declarations: { property: string; value: string }[];
}

export const SRC_DIR = resolve(__dirname, '..');

/** Every `.css` file of `apps/web/src`, relative to it. */
export function cssFiles(dir = SRC_DIR): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...cssFiles(path));
    else if (entry.name.endsWith('.css')) found.push(relative(SRC_DIR, path).replace(/\\/g, '/'));
  }
  return found.sort();
}

export function readCss(fileInSrc: string): string {
  return readFileSync(resolve(SRC_DIR, fileInSrc), 'utf8');
}

/** Index of the character after the `)`, `}` or quote that closes the one at `open`. */
function skipBalanced(text: string, open: number): number {
  const opener = text[open];
  if (opener === '"' || opener === "'") {
    let i = open + 1;
    while (i < text.length && text[i] !== opener) i += text[i] === '\\' ? 2 : 1;
    return i + 1;
  }
  const closer = opener === '(' ? ')' : opener === '{' ? '}' : ']';
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' || char === "'") {
      i = skipBalanced(text, i) - 1;
    } else if (char === opener) {
      depth += 1;
    } else if (char === closer && --depth === 0) {
      return i + 1;
    }
  }
  throw new Error(`unbalanced ${opener} in style sheet`);
}

/** Splits `text` at `separator` where it is not inside brackets, parentheses or quotes. */
export function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? '';
    if ('([{"\''.includes(char)) i = skipBalanced(text, i) - 1;
    else if (char === separator) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

function parseDeclarations(body: string): CssRule['declarations'] {
  return splitTopLevel(body, ';').flatMap((declaration) => {
    const colon = declaration.indexOf(':');
    if (colon < 0) return [];
    return [
      {
        property: declaration.slice(0, colon).trim().toLowerCase(),
        value: declaration.slice(colon + 1).trim(),
      },
    ];
  });
}

function parseBlock(text: string, file: string, conditions: string[], into: CssRule[]): void {
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) return;
    // A statement like `@import ...;` before the next block has no body.
    const prelude = text.slice(i, open).replace(/^[\s\S]*;/, '');
    const end = skipBalanced(text, open);
    const body = text.slice(open + 1, end - 1);
    const head = prelude.trim();
    if (/^@(media|supports|container|layer)\b/.test(head)) {
      parseBlock(body, file, [...conditions, head.replace(/\s+/g, ' ')], into);
    } else if (!/^@(-webkit-)?keyframes\b/.test(head)) {
      into.push({
        file,
        selector: head.replace(/\s+/g, ' '),
        selectors: splitTopLevel(head, ',').map((selector) => selector.replace(/\s+/g, ' ')),
        conditions,
        declarations: parseDeclarations(body),
      });
    }
    i = end;
  }
}

export function parseCss(source: string, file = ''): CssRule[] {
  const rules: CssRule[] = [];
  parseBlock(source.replace(/\/\*[\s\S]*?\*\//g, ''), file, [], rules);
  return rules;
}

export function parseCssFile(fileInSrc: string): CssRule[] {
  return parseCss(readCss(fileInSrc), fileInSrc);
}

export function allRules(): CssRule[] {
  return cssFiles().flatMap(parseCssFile);
}

/** True for rules that only apply to paper. */
export function isPrintOnly(rule: CssRule): boolean {
  return rule.conditions.some((condition) => /^@media\s+print\b/.test(condition));
}

/** The value of `property` in the last matching declaration of `rule`. */
export function declared(rule: CssRule, property: string): string | undefined {
  return rule.declarations.filter((d) => d.property === property).pop()?.value;
}

/** The rules with exactly this selector alternative (`.foo`, not `.foo .bar`). */
export function rulesFor(rules: CssRule[], selector: string): CssRule[] {
  return rules.filter((rule) => rule.selectors.includes(selector));
}

// --- values ---------------------------------------------------------------------------------

/** CSS pixels per unit, with the browser default of 16 px for `rem` and `em`. */
const PX_PER_UNIT: Record<string, number> = {
  px: 1,
  rem: 16,
  em: 16,
  // `ch` is about half an em in the system fonts of the app.
  ch: 8,
  pt: 96 / 72,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  in: 96,
};

/** `text` without the function calls named in `names`, including their arguments. */
function withoutCalls(text: string, names: string[]): string {
  let result = text;
  for (const name of names) {
    const pattern = new RegExp(`(?<![\\w-])${name}\\(`);
    for (let match = pattern.exec(result); match !== null; match = pattern.exec(result)) {
      const open = match.index + name.length;
      result = result.slice(0, match.index) + ' ' + result.slice(skipBalanced(result, open));
    }
  }
  return result;
}

/**
 * Fixed lengths in CSS pixels that `value` can force on an element. Arguments of `min()` and
 * `var()` do not count: `min(100%, 20rem)` can never be wider than its container, and a token is
 * checked where it is declared.
 */
export function fixedLengthsPx(value: string): number[] {
  const text = withoutCalls(value, ['min', 'var']);
  return [...text.matchAll(/(?<![\w.-])(-?\d*\.?\d+)(px|rem|em|ch|pt|cm|mm|in)\b/g)].map(
    (m) => Number(m[1]) * (PX_PER_UNIT[m[2] ?? ''] ?? 1),
  );
}

/** The custom properties declared by the rule with selector `selector`. */
export function tokensOf(rules: CssRule[], selector: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const rule of rulesFor(rules, selector)) {
    for (const { property, value } of rule.declarations) {
      if (property.startsWith('--')) tokens[property] = value;
    }
  }
  return tokens;
}

/** Replaces `var(--x)` by the token's value, repeatedly. Fails on a token that is not declared. */
export function resolveTokens(value: string, tokens: Record<string, string>): string {
  let result = value;
  for (let round = 0; round < 10 && result.includes('var('); round += 1) {
    result = result.replace(/var\((--[\w-]+)\)/g, (_match, name: string) => {
      const token = tokens[name];
      if (token === undefined) throw new Error(`token ${name} is not declared`);
      return token;
    });
  }
  return result;
}
