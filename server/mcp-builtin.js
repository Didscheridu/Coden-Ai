'use strict';
// server/mcp-builtin.js – Eingebaute Live-Konnektoren für offene, anmeldefreie Wissens-APIs
// (Wikipedia, arXiv, Hacker News, Open Library, npm Registry, Crossref DOI, PubMed, Semantic Scholar).
// Alle Aufrufe laufen gegen echte, öffentliche REST-APIs ohne Login/API-Key.

const UA = 'Coden-AI-Connector/1.0 (+https://coden-ai.app)';

async function fetchJson(url, { timeout = 10_000, headers = {} } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': UA, ...headers },
      signal: ac.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} von ${new URL(url).hostname}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function fetchText(url, { timeout = 10_000, headers = {} } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, ...headers },
      signal: ac.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} von ${new URL(url).hostname}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

const okResult = (data) => ({
  isError: false,
  content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }],
  structuredContent: typeof data === 'object' && data !== null ? data : undefined
});

const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const clampInt = (v, def, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.trunc(n)));
};

const BUILTINS = {
  wikipedia: {
    name: 'Wikipedia',
    url: 'https://de.wikipedia.org/api/rest_v1',
    tools: [
      {
        name: 'wikipedia_search',
        description: 'Sucht Artikel auf Wikipedia (Deutsch oder Englisch) zu einem Stichwort.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Suchbegriff' },
            lang: { type: 'string', description: 'Sprachcode, z. B. "de" (Standard) oder "en"' },
            limit: { type: 'integer', description: 'Anzahl Ergebnisse (1–15, Standard 6)' }
          }
        }
      },
      {
        name: 'wikipedia_summary',
        description: 'Lädt die kompakte Zusammenfassung und URL eines bestimmten Wikipedia-Artikels.',
        inputSchema: {
          type: 'object',
          required: ['title'],
          properties: {
            title: { type: 'string', description: 'Exakter Artikeltitel (z. B. "Photosynthese")' },
            lang: { type: 'string', description: 'Sprachcode, z. B. "de" (Standard) oder "en"' }
          }
        }
      }
    ],
    async call(tool, args) {
      const lang = /^[a-z]{2,3}$/i.test(String(args.lang || '')) ? String(args.lang).toLowerCase() : 'de';
      if (tool === 'wikipedia_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 6, 1, 15);
        const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${limit}&format=json`;
        const data = await fetchJson(url);
        const items = (data?.query?.search || []).map(x => ({
          title: x.title,
          snippet: stripHtml(x.snippet),
          url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(x.title || '').replace(/ /g, '_'))}`
        }));
        return okResult({ lang, query: q, count: items.length, items });
      }
      if (tool === 'wikipedia_summary') {
        const title = String(args.title || args.query || '').trim();
        if (!title) throw new Error('Artikeltitel (title) fehlt.');
        const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
        const data = await fetchJson(url);
        return okResult({
          title: data.title || title,
          description: data.description || '',
          extract: data.extract || '',
          url: data.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`
        });
      }
      throw new Error(`Unbekanntes Wikipedia-Werkzeug: ${tool}`);
    }
  },

  arxiv: {
    name: 'arXiv Papers',
    url: 'https://export.arxiv.org/api/query',
    tools: [
      {
        name: 'arxiv_search',
        description: 'Sucht wissenschaftliche Preprints auf arXiv (Informatik, Mathe, Physik, KI).',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Suchbegriff oder Thema' },
            limit: { type: 'integer', description: 'Anzahl Papers (1–15, Standard 6)' }
          }
        }
      },
      {
        name: 'arxiv_get_paper',
        description: 'Lädt Details und Abstract eines arXiv-Papers anhand seiner ID (z. B. 1706.03762).',
        inputSchema: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', description: 'arXiv-ID (z. B. "1706.03762")' }
          }
        }
      }
    ],
    async call(tool, args) {
      const parseEntries = (xml) => {
        const out = [];
        const blocks = String(xml || '').match(/<entry>[\s\S]*?<\/entry>/g) || [];
        for (const b of blocks) {
          const pick = (tag) => {
            const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
            return m ? m[1].replace(/\s+/g, ' ').trim() : '';
          };
          const authors = [...b.matchAll(/<name>([\s\S]*?)<\/name>/gi)].map(m => m[1].trim()).slice(0, 6);
          const idUrl = pick('id');
          out.push({
            id: idUrl.split('/abs/').pop() || idUrl,
            title: pick('title'),
            authors,
            published: pick('published').slice(0, 10),
            summary: pick('summary').slice(0, 500),
            url: idUrl
          });
        }
        return out;
      };
      if (tool === 'arxiv_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 6, 1, 15);
        const xml = await fetchText(`https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&start=0&max_results=${limit}`);
        const items = parseEntries(xml);
        return okResult({ query: q, count: items.length, items });
      }
      if (tool === 'arxiv_get_paper') {
        const id = String(args.id || '').trim().replace(/^arxiv:/i, '');
        if (!id) throw new Error('arXiv-ID fehlt.');
        const xml = await fetchText(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`);
        const items = parseEntries(xml);
        return okResult(items[0] || { error: 'Paper nicht gefunden' });
      }
      throw new Error(`Unbekanntes arXiv-Werkzeug: ${tool}`);
    }
  },

  hackernews: {
    name: 'Hacker News',
    url: 'https://hn.algolia.com/api/v1',
    tools: [
      {
        name: 'hn_top_stories',
        description: 'Lädt aktuelle Top-Beiträge von der Hacker-News-Startseite.',
        inputSchema: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: 'Anzahl Beiträge (1–20, Standard 10)' }
          }
        }
      },
      {
        name: 'hn_search',
        description: 'Durchsucht Hacker News nach Diskussionen, Artikeln und Tech-Themen.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Suchbegriff' },
            limit: { type: 'integer', description: 'Anzahl Treffer (1–20, Standard 8)' }
          }
        }
      }
    ],
    async call(tool, args) {
      const mapHit = (x) => ({
        id: x.objectID,
        title: x.title || x.story_title || '(ohne Titel)',
        author: x.author || '',
        points: Number(x.points) || 0,
        comments: Number(x.num_comments) || 0,
        url: x.url || `https://news.ycombinator.com/item?id=${x.objectID}`,
        hnUrl: `https://news.ycombinator.com/item?id=${x.objectID}`,
        createdAt: String(x.created_at || '').slice(0, 10)
      });
      if (tool === 'hn_top_stories') {
        const limit = clampInt(args.limit, 10, 1, 20);
        const data = await fetchJson(`https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${limit}`);
        const items = (data?.hits || []).map(mapHit);
        return okResult({ count: items.length, items });
      }
      if (tool === 'hn_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 8, 1, 20);
        const data = await fetchJson(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=${limit}`);
        const items = (data?.hits || []).map(mapHit);
        return okResult({ query: q, count: items.length, items });
      }
      throw new Error(`Unbekanntes Hacker-News-Werkzeug: ${tool}`);
    }
  },

  'open-library': {
    name: 'Open Library',
    url: 'https://openlibrary.org/search.json',
    tools: [
      {
        name: 'openlibrary_search',
        description: 'Sucht Bücher, Autoren und Erscheinungsjahre in Open Library.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Buchtitel, Autor oder Thema' },
            limit: { type: 'integer', description: 'Anzahl Bücher (1–15, Standard 6)' }
          }
        }
      },
      {
        name: 'openlibrary_isbn',
        description: 'Schlägt Buchdaten anhand einer ISBN-10 oder ISBN-13 nach.',
        inputSchema: {
          type: 'object',
          required: ['isbn'],
          properties: {
            isbn: { type: 'string', description: 'ISBN-Nummer' }
          }
        }
      }
    ],
    async call(tool, args) {
      if (tool === 'openlibrary_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 6, 1, 15);
        const data = await fetchJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=${limit}`);
        const items = (data?.docs || []).map(d => ({
          title: d.title || '',
          authors: (d.author_name || []).slice(0, 4),
          firstPublishYear: d.first_publish_year || null,
          isbn: Array.isArray(d.isbn) ? d.isbn[0] : '',
          url: d.key ? `https://openlibrary.org${d.key}` : ''
        }));
        return okResult({ query: q, count: items.length, items });
      }
      if (tool === 'openlibrary_isbn') {
        const isbn = String(args.isbn || '').replace(/[^0-9Xx]/g, '');
        if (!isbn) throw new Error('Gültige ISBN fehlt.');
        const data = await fetchJson(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`);
        return okResult({
          title: data.title || '',
          publishDate: data.publish_date || '',
          pages: data.number_of_pages || null,
          publishers: data.publishers || [],
          isbn,
          url: `https://openlibrary.org/isbn/${isbn}`
        });
      }
      throw new Error(`Unbekanntes Open-Library-Werkzeug: ${tool}`);
    }
  },

  'npm-registry': {
    name: 'npm Registry',
    url: 'https://registry.npmjs.org',
    tools: [
      {
        name: 'npm_search',
        description: 'Sucht JavaScript-/TypeScript-Pakete in der npm Registry.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Paketname oder Suchbegriff' },
            limit: { type: 'integer', description: 'Anzahl Pakete (1–15, Standard 8)' }
          }
        }
      },
      {
        name: 'npm_get_package',
        description: 'Lädt aktuelle Version, Beschreibung, Lizenz und Abhängigkeiten eines npm-Pakets.',
        inputSchema: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', description: 'Exakter Paketname (z. B. "express" oder "@types/node")' }
          }
        }
      }
    ],
    async call(tool, args) {
      if (tool === 'npm_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 8, 1, 15);
        const data = await fetchJson(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=${limit}`);
        const items = (data?.objects || []).map(o => ({
          name: o.package?.name || '',
          version: o.package?.version || '',
          description: o.package?.description || '',
          url: o.package?.links?.npm || ''
        }));
        return okResult({ query: q, count: items.length, items });
      }
      if (tool === 'npm_get_package') {
        const name = String(args.name || args.package || '').trim();
        if (!name) throw new Error('Paketname (name) fehlt.');
        const data = await fetchJson(`https://registry.npmjs.org/${encodeURIComponent(name)}`);
        const latest = data?.['dist-tags']?.latest || '';
        const ver = latest ? data?.versions?.[latest] : null;
        return okResult({
          name: data.name || name,
          latest,
          description: data.description || '',
          license: data.license || ver?.license || '',
          homepage: data.homepage || '',
          dependencies: Object.keys(ver?.dependencies || {}).slice(0, 25),
          url: `https://www.npmjs.com/package/${name}`
        });
      }
      throw new Error(`Unbekanntes npm-Werkzeug: ${tool}`);
    }
  },

  crossref: {
    name: 'Crossref DOI',
    url: 'https://api.crossref.org/works',
    tools: [
      {
        name: 'crossref_search',
        description: 'Sucht wissenschaftliche Publikationen und Zitationsdaten über Crossref.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Titel, Thema oder Autor' },
            limit: { type: 'integer', description: 'Anzahl Treffer (1–12, Standard 6)' }
          }
        }
      },
      {
        name: 'crossref_lookup_doi',
        description: 'Löst eine DOI auf und liefert vollständige bibliografische Angaben.',
        inputSchema: {
          type: 'object',
          required: ['doi'],
          properties: {
            doi: { type: 'string', description: 'DOI (z. B. "10.1038/nature12373")' }
          }
        }
      }
    ],
    async call(tool, args) {
      const mapWork = (w) => ({
        doi: w?.DOI || '',
        title: Array.isArray(w?.title) ? w.title[0] : (w?.title || ''),
        authors: (w?.author || []).slice(0, 6).map(a => [a.given, a.family].filter(Boolean).join(' ')),
        year: w?.issued?.['date-parts']?.[0]?.[0] || null,
        journal: Array.isArray(w?.['container-title']) ? w['container-title'][0] : '',
        url: w?.URL || (w?.DOI ? `https://doi.org/${w.DOI}` : '')
      });
      if (tool === 'crossref_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 6, 1, 12);
        const data = await fetchJson(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=${limit}`);
        const items = (data?.message?.items || []).map(mapWork);
        return okResult({ query: q, count: items.length, items });
      }
      if (tool === 'crossref_lookup_doi') {
        const doi = String(args.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '');
        if (!doi) throw new Error('DOI fehlt.');
        const data = await fetchJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
        return okResult(mapWork(data?.message));
      }
      throw new Error(`Unbekanntes Crossref-Werkzeug: ${tool}`);
    }
  },

  pubmed: {
    name: 'PubMed',
    url: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils',
    tools: [
      {
        name: 'pubmed_search',
        description: 'Sucht medizinische und biologische Fachartikel auf PubMed.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Medizinischer oder biologischer Suchbegriff' },
            limit: { type: 'integer', description: 'Anzahl Artikel (1–12, Standard 6)' }
          }
        }
      }
    ],
    async call(tool, args) {
      if (tool === 'pubmed_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 6, 1, 12);
        const search = await fetchJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=${limit}&term=${encodeURIComponent(q)}`);
        const ids = search?.esearchresult?.idlist || [];
        if (!ids.length) return okResult({ query: q, count: 0, items: [] });
        const sum = await fetchJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`);
        const items = ids.map(id => {
          const it = sum?.result?.[id];
          if (!it) return null;
          return {
            pmid: id,
            title: it.title || '',
            authors: (it.authors || []).slice(0, 5).map(a => a.name),
            source: it.source || '',
            pubdate: it.pubdate || '',
            url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`
          };
        }).filter(Boolean);
        return okResult({ query: q, count: items.length, items });
      }
      throw new Error(`Unbekanntes PubMed-Werkzeug: ${tool}`);
    }
  },

  'semantic-scholar': {
    name: 'Semantic Scholar',
    url: 'https://api.semanticscholar.org/graph/v1',
    tools: [
      {
        name: 'semantic_scholar_search',
        description: 'Sucht wissenschaftliche Fachartikel inkl. Zitationszahlen über Semantic Scholar.',
        inputSchema: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', description: 'Suchbegriff oder Paper-Titel' },
            limit: { type: 'integer', description: 'Anzahl Artikel (1–12, Standard 6)' }
          }
        }
      }
    ],
    async call(tool, args) {
      if (tool === 'semantic_scholar_search') {
        const q = String(args.query || args.q || '').trim();
        if (!q) throw new Error('Suchbegriff (query) fehlt.');
        const limit = clampInt(args.limit, 6, 1, 12);
        const fields = 'title,year,citationCount,authors,abstract,url';
        const data = await fetchJson(`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}&limit=${limit}&fields=${fields}`);
        const items = (data?.data || []).map(p => ({
          paperId: p.paperId,
          title: p.title || '',
          year: p.year || null,
          citations: Number(p.citationCount) || 0,
          authors: (p.authors || []).slice(0, 5).map(a => a.name),
          abstract: String(p.abstract || '').slice(0, 420),
          url: p.url || ''
        }));
        return okResult({ query: q, count: items.length, items });
      }
      throw new Error(`Unbekanntes Semantic-Scholar-Werkzeug: ${tool}`);
    }
  }
};

const normUrl = (u) => String(u || '').trim().replace(/\/+$/, '').toLowerCase();

function findBuiltin({ catalogId, url } = {}) {
  const id = String(catalogId || '').trim().toLowerCase();
  if (id && BUILTINS[id]) return { id, ...BUILTINS[id] };
  const u = normUrl(url);
  if (u) {
    for (const [k, def] of Object.entries(BUILTINS)) {
      if (normUrl(def.url) === u) return { id: k, ...def };
    }
  }
  return null;
}

function listBuiltinTools(catalogId) {
  const b = BUILTINS[String(catalogId || '').trim().toLowerCase()];
  return b ? b.tools : null;
}

module.exports = {
  BUILTINS,
  findBuiltin,
  listBuiltinTools
};
