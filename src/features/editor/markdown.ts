const SAFE_URL = /^(https?:\/\/|mailto:|#)/i;
const RELATIVE_URL = /^(\/|\.\/|\.\.\/|[^:/?#\s]+\/[^:?\s]*|[^:/?#\s]+(\.[a-z0-9]+)?([/?#]|$))/i;

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed === '') return false;
  if (SAFE_URL.test(trimmed)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return false;
  return RELATIVE_URL.test(trimmed);
}

export function isMarkdownFile(path: string): boolean {
  const base = path.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
  return (
    base.endsWith('.md') ||
    base.endsWith('.markdown') ||
    base.endsWith('.mdown') ||
    base.endsWith('.mkd') ||
    base === 'readme'
  );
}

export function escapeMarkdownHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderInline(source: string): string {
  let html = escapeMarkdownHtml(source);
  html = html.replace(/`([^`\n]+?)`/g, '<code class="rounded bg-surface-raised px-1 py-px font-mono text-[0.9em]">$1</code>');
  html = html.replace(/!\[([^\]]*?)\]\(([^)\s]+?)\)/g, (_m, alt: string, url: string) => {
    if (!isSafeUrl(url)) return alt;
    return `<img src="${url}" alt="${alt}" class="max-w-full rounded-md border border-border-subtle" loading="lazy" />`;
  });
  html = html.replace(/\[([^\]]+?)\]\(([^)\s]+?)\)/g, (_m, text: string, url: string) => {
    if (!isSafeUrl(url)) return text;
    return `<a href="${url}" data-md-link class="text-primary underline underline-offset-2">${text}</a>`;
  });
  html = html.replace(/&lt;(https?:\/\/[^&\s]+?)&gt;/g, '<a href="$1" data-md-link class="text-primary underline underline-offset-2">$1</a>');
  html = html.replace(/\*\*([^*]+?)\*\*/g, '<strong class="font-semibold">$1</strong>');
  html = html.replace(/__([^_]+?)__/g, '<strong class="font-semibold">$1</strong>');
  html = html.replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<em>$2</em>');
  html = html.replace(/(^|[^\w])_([^_\n]+?)_(?![\w])/g, '$1<em>$2</em>');
  html = html.replace(/~~([^~]+?)~~/g, '<del class="text-muted">$1</del>');
  return html;
}

function renderTable(header: string, rows: string[]): string {
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => `<td class="border border-border-subtle px-2 py-1">${renderInline(c.trim())}</td>`)
      .join('');
  const head = header
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => `<th class="border border-border-subtle bg-surface-raised/60 px-2 py-1 text-left font-semibold">${renderInline(c.trim())}</th>`)
    .join('');
  return `<table class="my-2 w-full border-collapse text-sm"><thead><tr>${head}</tr></thead><tbody>${rows.map((r) => `<tr>${cells(r)}</tr>`).join('')}</tbody></table>`;
}

const TABLE_DELIMITER = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;

export function renderMarkdown(source: string): string {
  const codeBlocks: string[] = [];
  const withPlaceholders = source.replace(/```([^\n]*)\n([\s\S]*?)(?:```|$)/g, (_m, lang: string, code: string) => {
    const language = lang.trim().split(/\s+/)[0] ?? '';
    const index = codeBlocks.length;
    codeBlocks.push(
      `<pre class="my-2 overflow-x-auto rounded-md border border-border-subtle bg-surface-raised/50 p-2.5 font-mono text-[11px] leading-5"><code${language ? ` class="language-${escapeMarkdownHtml(language)}"` : ''}>${escapeMarkdownHtml(code.replace(/\n$/, ''))}</code></pre>`,
    );
    return `\u0000CODEBLOCK${index}\u0000`;
  });

  const lines = withPlaceholders.split('\n');
  const out: string[] = [];
  let paragraph: string[] = [];
  let listTag: 'ul' | 'ol' | null = null;
  let quote: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join(' ').trim();
    paragraph = [];
    if (!text) return;
    const placeholder = text.match(/^\u0000CODEBLOCK(\d+)\u0000$/);
    if (placeholder) {
      out.push(codeBlocks[Number(placeholder[1])] ?? '');
      return;
    }
    out.push(`<p class="my-1.5 text-[13px] leading-6">${renderInline(text)}</p>`);
  };

  const flushList = () => {
    if (listTag) {
      out.push(listTag === 'ul' ? '</ul>' : '</ol>');
      listTag = null;
    }
  };

  const flushQuote = () => {
    if (quote.length === 0) return;
    out.push(`<blockquote class="my-2 border-l-2 border-primary/50 pl-3 text-muted">${quote.map((q) => `<p class="my-1 text-[13px] leading-6">${renderInline(q || ' ')}</p>`).join('')}</blockquote>`);
    quote = [];
  };

  const openList = (tag: 'ul' | 'ol') => {
    if (listTag === tag) return;
    flushList();
    listTag = tag;
    out.push(tag === 'ul' ? '<ul class="my-1.5 list-disc space-y-0.5 pl-6 text-[13px] leading-6">' : '<ol class="my-1.5 list-decimal space-y-0.5 pl-6 text-[13px] leading-6">');
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    const codePlaceholder = trimmed.match(/^\u0000CODEBLOCK(\d+)\u0000$/);
    if (codePlaceholder) {
      flushParagraph();
      flushList();
      flushQuote();
      out.push(codeBlocks[Number(codePlaceholder[1])] ?? '');
      continue;
    }

    if (/^(---|\*\*\*|___)\s*$/.test(trimmed)) {
      flushParagraph();
      flushList();
      flushQuote();
      out.push('<hr class="my-3 border-border-subtle" />');
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      flushQuote();
      const level = heading[1]?.length ?? 1;
      const sizes = ['', 'text-xl font-semibold mt-3 mb-1.5', 'text-lg font-semibold mt-3 mb-1', 'text-[15px] font-semibold mt-2.5 mb-1', 'text-sm font-semibold mt-2 mb-1', 'text-[13px] font-semibold mt-2 mb-1', 'text-xs font-semibold uppercase tracking-wide mt-2 mb-1'];
      out.push(`<h${level} class="${sizes[level] ?? ''}">${renderInline(heading[2] ?? '')}</h${level}>`);
      continue;
    }

    if (TABLE_DELIMITER.test(trimmed) && paragraph.length > 0) {
      const headerLine = paragraph.pop() ?? '';
      const headerText = headerLine.replace(/^\u0000CODEBLOCK\d+\u0000$/, '').trim();
      if (headerText.includes('|')) {
        flushParagraph();
        flushList();
        flushQuote();
        const rows: string[] = [];
        while (i + 1 < lines.length && (lines[i + 1] ?? '').includes('|') && (lines[i + 1] ?? '').trim() !== '') {
          rows.push(lines[i + 1] ?? '');
          i++;
        }
        out.push(renderTable(headerText, rows));
        continue;
      }
    }

    const quoteMatch = line.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      flushList();
      quote.push(quoteMatch[1] ?? '');
      continue;
    }
    if (quote.length > 0 && trimmed === '') {
      flushQuote();
      continue;
    }

    const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (task) {
      flushParagraph();
      flushQuote();
      openList('ul');
      const checked = task[1]?.toLowerCase() === 'x';
      out.push(`<li class="flex items-start gap-1.5"><span aria-hidden="true">${checked ? '☑' : '☐'}</span><span>${renderInline(task[2] ?? '')}</span></li>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      flushQuote();
      openList('ul');
      out.push(`<li>${renderInline(bullet[1] ?? '')}</li>`);
      continue;
    }
    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ordered) {
      flushParagraph();
      flushQuote();
      openList('ol');
      out.push(`<li>${renderInline(ordered[1] ?? '')}</li>`);
      continue;
    }

    if (trimmed === '') {
      flushParagraph();
      flushList();
      flushQuote();
      continue;
    }

    if (trimmed.endsWith('  ')) {
      paragraph.push(trimmed.replace(/\s+$/, ''));
      flushParagraph();
      continue;
    }
    paragraph.push(trimmed);
  }

  flushParagraph();
  flushList();
  flushQuote();

  const html = out.join('\n');
  return html === '' ? '<p class="py-8 text-center text-sm text-faint">Nothing to preview</p>' : html;
}
