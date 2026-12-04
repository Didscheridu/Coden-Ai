// shared/computer-core.js – Reine Logik für Codens virtuellen Computer & autonomen Agent-Loop.
// Läuft identisch im Browser (window.CodenComputerCore) und in Node (require('../shared/computer-core')).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CodenComputerCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_PATH_LEN = 140;
  const MAX_DEPTH = 6;
  const MAX_ACTIONS_PER_TURN = 10;

  // Strikte Pfad-Normalisierung für das virtuelle Dateisystem (keine Host-Pfade, kein "..", keine Null-Bytes)
  function normalizePath(raw) {
    if (typeof raw !== 'string') return { ok: false, error: 'Dateipfad fehlt.' };
    let p = raw.trim().replace(/\\/g, '/');
    if (!p) return { ok: false, error: 'Dateipfad ist leer.' };
    if (p.includes('\0') || /[\x00-\x1f\x7f]/.test(p)) {
      return { ok: false, error: 'Ungültige Steuerzeichen im Dateipfad.' };
    }
    if (/^[a-zA-Z]:/.test(p) || p.startsWith('/')) {
      return { ok: false, error: 'Absolute Pfade sind nicht erlaubt – nutze relative Pfade wie app.js oder src/index.html.' };
    }
    p = p.replace(/^(?:\.\/)+/, '').replace(/\/+/g, '/').replace(/\/$/, '');
    if (!p) return { ok: false, error: 'Dateipfad ist leer.' };
    if (p.length > MAX_PATH_LEN) return { ok: false, error: `Dateipfad zu lang (max. ${MAX_PATH_LEN} Zeichen).` };
    const segs = p.split('/');
    if (segs.length > MAX_DEPTH) return { ok: false, error: `Zu tief verschachtelt (max. ${MAX_DEPTH} Ebenen).` };
    for (const seg of segs) {
      if (!seg || seg === '.' || seg === '..') {
        return { ok: false, error: 'Ungültiges Pfadsegment (.. oder . nicht erlaubt).' };
      }
      if (!/^[a-zA-Z0-9._-]+$/.test(seg)) {
        return { ok: false, error: `Unerlaubtes Zeichen in „${seg}“. Erlaubt: Buchstaben, Zahlen, ., _, -` };
      }
    }
    return { ok: true, path: segs.join('/') };
  }

  function parseAttrs(raw) {
    const out = {};
    const str = String(raw || '');
    const re = /([a-zA-Z_][a-zA-Z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/g;
    let m;
    while ((m = re.exec(str))) {
      out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
    }
    return out;
  }

  // Extrahiert <agent_plan>…</agent_plan> (nummerierte oder Aufzählungs-Schritte)
  function parseAgentPlan(text) {
    const src = String(text || '');
    const m = src.match(/<agent_plan(?:\s[^>]*)?>([\s\S]*?)<\/agent_plan>/i);
    if (!m) return [];
    const lines = m[1].split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const items = [];
    for (const line of lines) {
      const done = /^(?:[-*]\s*)?\[[xX✓✔]\]\s*/.test(line);
      const active = /^(?:[-*]\s*)?\[[~>*]\]\s*/.test(line);
      const clean = line
        .replace(/^(?:[-*]\s*)?\[[^\]]*\]\s*/, '')
        .replace(/^\d+[.)]\s*/, '')
        .replace(/^[-*•]\s*/, '')
        .trim();
      if (!clean) continue;
      items.push({
        text: clean.slice(0, 140),
        status: done ? 'done' : (active ? 'active' : 'pending')
      });
      if (items.length >= 8) break;
    }
    return items;
  }

  // Extrahiert alle Computer-Aktionen in exakter Reihenfolge aus einer KI-Antwort
  function parseComputerActions(text) {
    const src = String(text || '');
    const actions = [];
    const re = /<(computer_write|computer_read|computer_run|computer_list|computer_delete|computer_preview)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
    let m;
    while ((m = re.exec(src))) {
      if (actions.length >= MAX_ACTIONS_PER_TURN) break;
      const tag = m[1].toLowerCase();
      const attrs = parseAttrs(m[2]);
      const body = typeof m[3] === 'string' ? m[3] : '';
      if (tag === 'computer_write') {
        const path = (attrs.path || attrs.file || '').trim();
        if (!path) continue;
        // Eine führende/abschließende Leerzeile direkt nach/vor dem Tag sauber entfernen
        const content = body.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
        actions.push({ type: 'write', path, content });
      } else if (tag === 'computer_read') {
        const path = (attrs.path || attrs.file || body.trim()).trim();
        if (!path) continue;
        actions.push({ type: 'read', path });
      } else if (tag === 'computer_run') {
        const lang = (attrs.lang || attrs.type || attrs.mode || 'shell').toLowerCase();
        const file = (attrs.file || attrs.path || '').trim();
        const command = (attrs.cmd || attrs.command || '').trim();
        const code = body.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
        actions.push({
          type: 'run',
          lang: ['js', 'javascript', 'test', 'shell', 'check'].includes(lang) ? (lang === 'javascript' ? 'js' : lang) : 'shell',
          file,
          command: command || (lang === 'shell' ? code.trim() : ''),
          code: lang === 'shell' ? '' : code
        });
      } else if (tag === 'computer_list') {
        actions.push({ type: 'list', path: (attrs.path || '').trim() });
      } else if (tag === 'computer_delete') {
        const path = (attrs.path || attrs.file || body.trim()).trim();
        if (!path) continue;
        actions.push({ type: 'delete', path });
      } else if (tag === 'computer_preview') {
        const path = (attrs.path || attrs.file || 'index.html').trim() || 'index.html';
        actions.push({ type: 'preview', path });
      }
    }
    return actions;
  }

  function hasComputerAction(text) {
    return /<(computer_write|computer_read|computer_run|computer_list|computer_delete|computer_preview)\b/i.test(String(text || ''));
  }

  // Entfernt alle Agent- & Computer-Tags (inkl. noch ungeschlossener Tags beim Live-Streaming)
  function stripComputerTags(text) {
    let out = String(text || '');
    out = out.replace(/<agent_plan(?:\s[^>]*)?>[\s\S]*?<\/agent_plan>/gi, '');
    out = out.replace(/<(computer_write|computer_read|computer_run|computer_list|computer_delete|computer_preview)\b[^>]*?\/>/gi, '');
    out = out.replace(/<(computer_write|computer_read|computer_run|computer_list|computer_delete|computer_preview)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    // Unvollständige offene Blöcke am Ende während des Streamings verbergen
    out = out.replace(/<(?:agent_plan|computer_write|computer_read|computer_run|computer_list|computer_delete|computer_preview)\b[\s\S]*$/i, '');
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }

  // Baut eine knappe, präzise Rückmeldung für die nächste Runde des autonomen Agent-Loops
  function buildComputerFeedback(results, snapshot) {
    const lines = ['[CODEN COMPUTER – AUSFÜHRUNGSERGEBNIS]'];
    const arr = Array.isArray(results) ? results : [];
    let hasFailure = false;

    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      if (r.ok === false) hasFailure = true;
      if (r.type === 'write') {
        lines.push(r.ok
          ? `• write ${r.path}: OK (${r.bytes ?? 0} Bytes)`
          : `• write ${r.path}: FEHLER – ${r.error || 'fehlgeschlagen'}`);
      } else if (r.type === 'read') {
        lines.push(r.ok
          ? `• read ${r.path} (${r.bytes ?? 0} Bytes):\n\`\`\`\n${String(r.content || '').slice(0, 4500)}\n\`\`\``
          : `• read ${r.path}: FEHLER – ${r.error || 'nicht gefunden'}`);
      } else if (r.type === 'delete') {
        lines.push(r.ok ? `• delete ${r.path}: gelöscht` : `• delete ${r.path}: FEHLER – ${r.error}`);
      } else if (r.type === 'list') {
        const names = Array.isArray(r.files) ? r.files.map(f => `${f.path} (${f.bytes} B)`).join(', ') : '(leer)';
        lines.push(`• list: ${names || '(keine Dateien)'}`);
      } else if (r.type === 'run') {
        const label = r.command || r.file || r.lang || 'run';
        const status = r.ok ? 'OK' : 'FEHLER';
        const testInfo = r.tests && (r.tests.passed || r.tests.failed)
          ? ` | Tests: ${r.tests.passed} bestanden, ${r.tests.failed} fehlgeschlagen`
          : '';
        lines.push(`• run [${r.lang || 'shell'}] ${label}: ${status}${testInfo}${Number.isFinite(r.durationMs) ? ` (${r.durationMs} ms)` : ''}`);
        if (Array.isArray(r.logs) && r.logs.length) {
          lines.push('  stdout:\n' + r.logs.slice(0, 40).map(l => '    ' + String(l)).join('\n'));
        }
        if (r.result !== undefined && r.result !== '') {
          lines.push('  return: ' + String(r.result).slice(0, 500));
        }
        if (r.error) {
          lines.push('  stderr: ' + String(r.error).slice(0, 900));
        }
      } else if (r.type === 'preview') {
        const errs = Array.isArray(r.runtimeErrors) ? r.runtimeErrors : [];
        const staticErrs = Array.isArray(r.staticErrors) ? r.staticErrors : [];
        const allErrs = [...staticErrs, ...errs];
        if (allErrs.length) hasFailure = true;
        lines.push(`• preview ${r.path}: ${allErrs.length ? `${allErrs.length} Problem(e) erkannt` : 'OK (0 Fehler im Live-Test)'}`);
        if (allErrs.length) {
          lines.push('  Fehler:\n' + allErrs.slice(0, 12).map(e => '    - ' + String(e)).join('\n'));
        }
        if (Array.isArray(r.consoleLogs) && r.consoleLogs.length) {
          lines.push('  console:\n' + r.consoleLogs.slice(0, 15).map(l => '    ' + String(l)).join('\n'));
        }
      }
    }

    if (snapshot && Array.isArray(snapshot.files)) {
      const fList = snapshot.files.map(f => f.path).join(', ');
      lines.push(`\nAktuelle Dateien auf Codens Computer (${snapshot.files.length}): ${fList || '(leer)'}`);
    }

    lines.push('');
    if (hasFailure) {
      lines.push('Es gab mindestens einen Fehler oder fehlgeschlagenen Test. Analysiere die genaue Fehlermeldung, korrigiere die betroffene Datei mit <computer_write> und teste erneut mit <computer_run> oder <computer_preview>, bis alles fehlerfrei läuft.');
    } else {
      lines.push('Alle bisherigen Computer-Schritte waren erfolgreich. Wenn noch Tests oder weitere Dateien fehlen, führe den nächsten Schritt aus. Wenn alles fertig und verifiziert ist, antworte jetzt klar und übersichtlich dem Nutzer (ohne die internen Computer-Tags zu wiederholen).');
    }

    return lines.join('\n');
  }

  // Bündelt eine HTML-Datei aus dem virtuellen Dateisystem mit lokalen CSS/JS-Dateien
  // und injiziert eine sichere, isolierte Konsolen-/Fehler-Sonde per postMessage.
  function bundleHtmlForPreview(filesMap, entryPath = 'index.html', probeToken = 'coden-preview') {
    const files = filesMap && typeof filesMap === 'object' ? filesMap : {};
    const norm = normalizePath(entryPath);
    const target = norm.ok && typeof files[norm.path] === 'string'
      ? norm.path
      : Object.keys(files).find(k => /\.html?$/i.test(k));
    if (!target || typeof files[target] !== 'string') {
      return { ok: false, error: `Keine HTML-Datei „${entryPath}“ im Arbeitsbereich gefunden.`, html: '' };
    }

    const baseDir = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : '';
    const resolveLocal = (href) => {
      if (!href || /^(?:https?:|data:|blob:|\/\/|#)/i.test(href.trim())) return null;
      const clean = href.trim().split(/[?#]/)[0];
      const joined = baseDir && !clean.startsWith('./') ? `${baseDir}/${clean}` : clean.replace(/^\.\//, '');
      const n = normalizePath(joined);
      if (n.ok && typeof files[n.path] === 'string') return n.path;
      const n2 = normalizePath(clean);
      if (n2.ok && typeof files[n2.path] === 'string') return n2.path;
      return null;
    };

    const missingAssets = [];
    let html = String(files[target]);

    // Lokale Stylesheets (<link rel="stylesheet" href="style.css">) inline einbetten
    html = html.replace(/<link\b([^>]*?)>/gi, (full, attrsRaw) => {
      const attrs = parseAttrs(attrsRaw);
      if (String(attrs.rel || '').toLowerCase() !== 'stylesheet' || !attrs.href) return full;
      if (/^(?:https?:|data:|\/\/)/i.test(attrs.href)) return full;
      const resolved = resolveLocal(attrs.href);
      if (!resolved) {
        missingAssets.push(`CSS nicht gefunden: ${attrs.href}`);
        return full;
      }
      return `<style data-src="${resolved}">\n${files[resolved]}\n</style>`;
    });

    // Lokale Skripte (<script src="app.js"></script>) inline einbetten
    html = html.replace(/<script\b([^>]*?)><\/script>/gi, (full, attrsRaw) => {
      const attrs = parseAttrs(attrsRaw);
      if (!attrs.src || /^(?:https?:|data:|\/\/)/i.test(attrs.src)) return full;
      const resolved = resolveLocal(attrs.src);
      if (!resolved) {
        missingAssets.push(`Script nicht gefunden: ${attrs.src}`);
        return full;
      }
      const safeCode = String(files[resolved]).replace(/<\/script/gi, '<\\/script');
      const typeAttr = attrs.type ? ` type="${attrs.type.replace(/"/g, '')}"` : '';
      return `<script${typeAttr} data-src="${resolved}">\n${safeCode}\n</script>`;
    });

    const tokenJson = JSON.stringify(String(probeToken || 'coden-preview'));
    const probeScript = `<script>
(function(){
  var TOKEN = ${tokenJson};
  function send(kind, payload){
    try { parent.postMessage({ __codenComputer: TOKEN, kind: kind, payload: payload }, '*'); } catch(_) {}
  }
  function fmt(a){
    if (typeof a === 'string') return a;
    if (a instanceof Error) return a.name + ': ' + a.message;
    try { return JSON.stringify(a); } catch(_) { return String(a); }
  }
  ['log','info','warn','error'].forEach(function(lvl){
    var orig = console[lvl];
    console[lvl] = function(){
      var args = Array.prototype.slice.call(arguments).map(fmt).join(' ');
      send(lvl === 'error' ? 'console-error' : 'console', { level: lvl, text: args.slice(0, 1000) });
      if (orig) try { orig.apply(console, arguments); } catch(_) {}
    };
  });
  window.addEventListener('error', function(e){
    send('runtime-error', { message: (e && e.message) ? String(e.message) : 'Unbekannter Laufzeitfehler', line: e && e.lineno || 0 });
  });
  window.addEventListener('unhandledrejection', function(e){
    var r = e && e.reason;
    send('runtime-error', { message: 'Unhandled Promise: ' + fmt(r), line: 0 });
  });
  window.addEventListener('DOMContentLoaded', function(){
    send('ready', { title: document.title || '', textLen: (document.body && document.body.innerText ? document.body.innerText.trim().length : 0) });
  });
})();
</script>`;

    if (/<head\b[^>]*>/i.test(html)) {
      html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${probeScript}`);
    } else if (/<html\b[^>]*>/i.test(html)) {
      html = html.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>${probeScript}</head>`);
    } else {
      html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">${probeScript}</head><body>${html}</body></html>`;
    }

    return { ok: true, path: target, html, missingAssets };
  }

  return {
    MAX_PATH_LEN,
    MAX_DEPTH,
    MAX_ACTIONS_PER_TURN,
    normalizePath,
    parseAgentPlan,
    parseComputerActions,
    hasComputerAction,
    stripComputerTags,
    buildComputerFeedback,
    bundleHtmlForPreview
  };
});
