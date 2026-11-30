// js/widgets/github-widgets.js – 15 interaktive GitHub & Developer Suite Elemente (Live-Daten + Live-Vorschau).
import { apiJson } from '../backend.js';
import { toast } from '../toast.js';
import { parseLines, parseTable, fmtDe } from './registry.js';
import { h, ic, widgetShell, loadingRow, errorRow, liveApi, openInSplitBrowser, openGithubPreview, copyText, relTime, registerWidgets } from './helpers.js';

const LANG_COLORS = {
    JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', HTML: '#e34c26', CSS: '#563d7c',
    Java: '#b07219', Rust: '#dea584', Go: '#00ADD8', 'C++': '#f34b7d', C: '#555555', 'C#': '#178600',
    PHP: '#4F5D95', Ruby: '#701516', Swift: '#F05138', Kotlin: '#A97BFF', Shell: '#89e051',
    Vue: '#41b883', Svelte: '#ff3e00', Dart: '#00B4AB', SCSS: '#c6538c', JSON: '#8a8a96'
};

function cleanRepo(w) {
    const raw = w.attrs.repo || w.attrs.url || parseLines(w.body)[0] || '';
    const s = String(raw).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '').replace(/\/+$/, '');
    const m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
    return m ? `${m[1]}/${m[2]}` : '';
}

function compileBundleHtml(bundle) {
    const files = bundle?.files || {};
    const htmlKey = Object.keys(files).find(k => /(^|\/)index\.html?$/i.test(k))
        || Object.keys(files).find(k => /\.html?$/i.test(k));
    if (htmlKey) {
        let html = String(files[htmlKey] || '');
        const dir = htmlKey.includes('/') ? htmlKey.slice(0, htmlKey.lastIndexOf('/') + 1) : '';
        const findLocal = (ref) => {
            const c = String(ref || '').replace(/^\.\//, '').replace(/^\//, '').split('?')[0];
            if (files[c]) return c;
            if (dir && files[dir + c]) return dir + c;
            return null;
        };
        const repoFull = String(bundle?.fullName || (typeof bundle?.repo === 'string' ? bundle.repo : bundle?.repo?.full_name) || '').trim();
        const branch = String(bundle?.branch || 'main').trim();
        html = html.replace(/<link\b([^>]*)>/gi, (m, attrs) => {
            if (!/\brel\s*=\s*["']?stylesheet["']?/i.test(attrs)) return m;
            const hm = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
            if (!hm || /^https?:\/\//i.test(hm[1])) return m;
            const k = findLocal(hm[1]);
            return k ? `<style>/* ${k} */\n${files[k]}</style>` : m;
        });
        html = html.replace(/<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
            if (/^https?:\/\//i.test(src)) return m;
            const k = findLocal(src);
            if (!k) return m;
            const isMod = /type=["']module["']/i.test(a + b);
            return `<script${isMod ? ' type="module"' : ''}>/* ${k} */\n${String(files[k]).replace(/<\/script>/gi, '<\\/script>')}</script>`;
        });
        if (repoFull && !/<base\b/i.test(html)) {
            const baseHref = `https://raw.githubusercontent.com/${repoFull}/${encodeURIComponent(branch)}/${dir}`;
            html = /<head\b[^>]*>/i.test(html)
                ? html.replace(/<head\b[^>]*>/i, (m) => `${m}<base href="${baseHref}">`)
                : `<base href="${baseHref}">` + html;
        }
        return { html, entry: htmlKey, isApp: true };
    }
    const names = Object.keys(files);
    const readmeKey = names.find(k => /^readme/i.test(k));
    const esc = (s) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
      body{font-family:system-ui,-apple-system,sans-serif;background:#141418;color:#ececf1;margin:0;padding:20px;line-height:1.55}
      h2{margin:0 0 6px;font-size:18px} p{color:#a1a1aa;margin:0 0 14px;font-size:13px}
      pre{background:#1c1c22;border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:12px;overflow:auto;font-size:12px}
      ul{padding-left:18px;font-size:12.5px;columns:2;color:#d4d4d8}
    </style></head><body>
      <h2>${esc(bundle?.fullName || (typeof bundle?.repo === 'string' ? bundle.repo : bundle?.repo?.full_name) || 'GitHub Projekt')}</h2>
      <p>${esc(bundle?.description || bundle?.repo?.description || 'Keine statische index.html gefunden – Dateiübersicht des Repos.')}</p>
      ${readmeKey ? `<pre>${esc(String(files[readmeKey]).slice(0, 10000))}</pre>` : ''}
      <ul>${names.slice(0, 30).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    </body></html>`;
    return { html, entry: readmeKey || names[0] || '', isApp: false };
}

// 1. <github_preview repo="owner/name" branch="main"/>
function buildGithubPreview(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const branch = w.attrs.branch || '';
    const { box, body } = widgetShell('cw-gh-preview', {
        icon: 'play_circle',
        title: `Live-Vorschau · ${repo}`,
        meta: branch || 'GitHub',
        actions: [
            h('button', { type: 'button', class: 'cw-mini-btn', title: 'Im Coden Browser öffnen', onclick: () => openGithubPreview(repo, branch) }, ic('open_in_browser'), ' Browser')
        ]
    });
    body.append(loadingRow(`Lade Projektdateien von ${repo} …`));

    liveApi(`/github?kind=bundle&repo=${encodeURIComponent(repo)}${branch ? `&branch=${encodeURIComponent(branch)}` : ''}`, { ghAuth: true })
        .then((bundle) => {
            if (!box.isConnected) return;
            const compiled = compileBundleHtml(bundle);
            const fileNames = Object.keys(bundle.files || {});
            let vp = 'desktop';
            let showFiles = false;
            let activeFile = fileNames[0] || '';

            const stage = h('div', { class: 'cw-ghp-stage' });
            const frame = h('iframe', {
                class: 'cw-ghp-frame vp-desktop',
                title: `Vorschau ${repo}`,
                sandbox: 'allow-scripts allow-forms allow-modals',
                referrerpolicy: 'no-referrer'
            });
            frame.srcdoc = compiled.html;

            const fileDrawer = h('div', { class: 'cw-ghp-drawer hidden' });
            const renderDrawer = () => {
                fileDrawer.classList.toggle('hidden', !showFiles);
                if (!showFiles) return;
                const tabs = h('div', { class: 'cw-ghp-ftabs' },
                    ...fileNames.slice(0, 14).map(fn =>
                        h('button', {
                            type: 'button',
                            class: fn === activeFile ? 'active' : '',
                            onclick: () => { activeFile = fn; renderDrawer(); }
                        }, fn)
                    )
                );
                const pre = h('pre', { class: 'cw-code-pre' }, h('code', { text: String(bundle.files[activeFile] || '').slice(0, 12000) }));
                fileDrawer.replaceChildren(tabs, pre);
            };

            const importBtn = h('button', {
                type: 'button',
                class: 'cw-mini-btn primary',
                onclick: async () => {
                    importBtn.disabled = true;
                    try {
                        const slug = repo.split('/')[1].toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 32) || 'github-app';
                        const res = await apiJson('/apps', {
                            method: 'POST',
                            body: JSON.stringify({
                                name: bundle.name || bundle.repo?.name || slug,
                                description: bundle.description || bundle.repo?.description || `Importiert von ${repo}`,
                                files: bundle.files
                            })
                        });
                        toast('In Coden Apps importiert!', { type: 'ok' });
                        if (res?.id) location.hash = `#/apps/${res.id}`;
                    } catch (e) {
                        toast(e?.message || 'Import fehlgeschlagen', { type: 'error' });
                    } finally {
                        importBtn.disabled = false;
                    }
                }
            }, ic('download'), ' In Coden Apps');

            const bar = h('div', { class: 'cw-ghp-bar' },
                h('span', { class: 'cw-pro-meta', text: `${bundle.branch || 'main'} · ${fileNames.length} Dateien${compiled.entry ? ' · ' + compiled.entry : ''}` }),
                h('div', { class: 'cw-ghp-btns' },
                    ...[['desktop', 'computer'], ['tablet', 'tablet'], ['mobile', 'smartphone']].map(([id, iconName]) =>
                        h('button', {
                            type: 'button',
                            class: 'cw-mini-btn' + (vp === id ? ' active' : ''),
                            title: id,
                            onclick: (e) => {
                                vp = id;
                                frame.className = `cw-ghp-frame vp-${id}`;
                                e.currentTarget.parentElement.querySelectorAll('.active').forEach(b => b.classList.remove('active'));
                                e.currentTarget.classList.add('active');
                            }
                        }, ic(iconName))
                    ),
                    h('button', { type: 'button', class: 'cw-mini-btn', title: 'Neu laden', onclick: () => { frame.srcdoc = compiled.html; } }, ic('refresh')),
                    h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { showFiles = !showFiles; renderDrawer(); } }, ic('code'), ' Dateien'),
                    importBtn
                )
            );
            stage.append(bar, h('div', { class: 'cw-ghp-wrap' }, frame), fileDrawer);
            body.replaceChildren(stage);
        })
        .catch((e) => { if (box.isConnected) body.replaceChildren(errorRow(e?.message || `Repo ${repo} konnte nicht geladen werden.`)); });

    return box;
}

// 2. <github_repo repo="owner/name"/>
function buildGithubRepo(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-repo', { icon: 'folder_code', title: repo, meta: 'GitHub Repository' });
    body.append(loadingRow('Lade Repository-Daten …'));
    liveApi(`/github?kind=repo&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then((r) => {
            if (!box.isConnected) return;
            const langColor = LANG_COLORS[r.language] || '#8b7cf6';
            const stats = h('div', { class: 'cw-kv-strip' },
                h('div', {}, h('b', { text: fmtDe(r.stars, 0) }), h('span', { text: 'Sterne' })),
                h('div', {}, h('b', { text: fmtDe(r.forks, 0) }), h('span', { text: 'Forks' })),
                h('div', {}, h('b', { text: fmtDe(r.open_issues, 0) }), h('span', { text: 'Issues' })),
                h('div', {}, h('b', { text: r.license || '–' }), h('span', { text: 'Lizenz' }))
            );
            const metaLine = [
                r.language ? r.language : null,
                r.default_branch ? `Branch: ${r.default_branch}` : null,
                r.updated_at ? `Update ${relTime(r.updated_at)}` : null
            ].filter(Boolean).join(' · ');

            const actions = h('div', { class: 'cw-pro-actions' },
                h('button', { type: 'button', class: 'cw-mini-btn primary', onclick: () => openGithubPreview(repo, r.default_branch) }, ic('play_arrow'), ' Live-Vorschau'),
                h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => openInSplitBrowser(r.html_url || `https://github.com/${repo}`) }, ic('public'), ' Im Browser'),
                h('a', { class: 'cw-mini-btn', href: r.html_url || `https://github.com/${repo}`, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'), ' GitHub')
            );
            body.replaceChildren(
                r.description ? h('p', { class: 'cw-pro-desc', text: r.description }) : null,
                h('div', { class: 'cw-gh-lang-line' },
                    r.language ? h('i', { class: 'cw-dot', style: { background: langColor } }) : null,
                    h('span', { text: metaLine })
                ),
                r.topics?.length ? h('div', { class: 'cw-pro-meta', text: r.topics.slice(0, 6).map(t => '#' + t).join(' · ') }) : null,
                stats,
                actions
            );
        })
        .catch((e) => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 3. <github_tree repo="owner/name"/>
function buildGithubTree(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-tree', { icon: 'account_tree', title: `Dateibaum · ${repo}`, meta: w.attrs.branch || 'GitHub' });
    body.append(loadingRow('Lade Dateistruktur …'));
    liveApi(`/github?kind=tree&repo=${encodeURIComponent(repo)}${w.attrs.branch ? `&branch=${encodeURIComponent(w.attrs.branch)}` : ''}`, { ghAuth: true })
        .then((res) => {
            if (!box.isConnected) return;
            const entries = (res.entries || []).slice(0, 120);
            const previewBox = h('div', { class: 'cw-gh-file-inline hidden' });
            const list = h('div', { class: 'cw-tree-list' });
            entries.forEach((en) => {
                const isDir = en.type === 'tree';
                const depth = (en.path.match(/\//g) || []).length;
                const name = en.path.split('/').pop();
                const row = h('button', {
                    type: 'button',
                    class: 'cw-tree-row' + (isDir ? ' dir' : ''),
                    style: { paddingLeft: `${10 + Math.min(depth, 5) * 14}px` },
                    onclick: async () => {
                        if (isDir) return;
                        previewBox.classList.remove('hidden');
                        previewBox.replaceChildren(loadingRow(`Lade ${en.path} …`));
                        try {
                            const f = await liveApi(`/github?kind=file&repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(en.path)}`, { ghAuth: true });
                            previewBox.replaceChildren(
                                h('div', { class: 'cw-code-head' },
                                    h('code', { text: f.path }),
                                    h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(f.content) }, ic('content_copy'), ' Kopieren')
                                ),
                                h('pre', { class: 'cw-code-pre' }, h('code', { text: String(f.content || '').slice(0, 14000) }))
                            );
                        } catch (err) {
                            previewBox.replaceChildren(errorRow(err.message));
                        }
                    }
                },
                ic(isDir ? 'folder' : 'description'),
                h('span', { class: 'cw-tree-name', text: name }),
                !isDir && en.size ? h('small', { text: en.size > 1024 ? `${(en.size / 1024).toFixed(1)} KB` : `${en.size} B` }) : null
                );
                list.append(row);
            });
            body.replaceChildren(list, previewBox);
        })
        .catch((e) => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 4. <github_file repo="owner/name" path="package.json"/>
function buildGithubFile(w) {
    const repo = cleanRepo(w);
    const path = w.attrs.path || '';
    const { box, body } = widgetShell('cw-gh-file', {
        icon: 'code',
        title: path || repo || 'Code-Datei',
        meta: repo
    });
    const renderCode = (content, filePath, htmlUrl) => {
        const lines = String(content || '').split('\n');
        const pre = h('pre', { class: 'cw-code-pre cw-code-lines' });
        lines.slice(0, 350).forEach((ln, idx) => {
            pre.append(h('div', { class: 'cw-cl' }, h('span', { class: 'cw-ln', text: String(idx + 1) }), h('code', { text: ln || ' ' })));
        });
        body.replaceChildren(
            h('div', { class: 'cw-code-head' },
                h('span', { class: 'cw-pro-meta', text: `${filePath} · ${lines.length} Zeilen` }),
                h('div', { class: 'cw-ghp-btns' },
                    h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(content) }, ic('content_copy'), ' Kopieren'),
                    htmlUrl ? h('a', { class: 'cw-mini-btn', href: htmlUrl, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'), ' GitHub') : null
                )
            ),
            pre
        );
    };
    if (w.body && w.body.trim().length > 2 && (!repo || !path)) {
        renderCode(w.body, path || 'code', '');
        return box;
    }
    if (!repo || !path) return null;
    body.append(loadingRow(`Lade ${path} …`));
    liveApi(`/github?kind=file&repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(path)}`, { ghAuth: true })
        .then(f => { if (box.isConnected) renderCode(f.content, f.path, f.html_url); })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 5. <github_readme repo="owner/name"/>
function buildGithubReadme(w, md) {
    const repo = cleanRepo(w);
    if (!repo && !w.body) return null;
    const { box, body } = widgetShell('cw-gh-readme', { icon: 'description', title: `README · ${repo || 'Projekt'}`, meta: 'Dokumentation' });
    const showMd = (text) => {
        const div = h('div', { class: 'cw-readme-md md' });
        div.innerHTML = md ? md(String(text || '').slice(0, 12000), true) : '';
        if (!md) div.textContent = String(text || '').slice(0, 12000);
        body.replaceChildren(div);
    };
    if (!repo && w.body) { showMd(w.body); return box; }
    body.append(loadingRow('Lade README …'));
    liveApi(`/github?kind=readme&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(r => { if (box.isConnected) showMd(r.content); })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 6. <github_diff repo="owner/name" sha="..."/>
function buildGithubDiff(w) {
    const repo = cleanRepo(w);
    const sha = w.attrs.sha || '';
    const { box, body } = widgetShell('cw-gh-diff', { icon: 'difference', title: `Commit-Diff · ${repo || 'Änderungen'}`, meta: sha ? sha.slice(0, 7) : 'Letzter Commit' });
    const renderPatch = (files, msg, author) => {
        const wrap = h('div', { class: 'cw-diff-wrap' });
        if (msg) wrap.append(h('div', { class: 'cw-pro-desc', text: `${msg}${author ? ' · ' + author : ''}` }));
        for (const f of files.slice(0, 10)) {
            const pre = h('div', { class: 'cw-diff-lines' });
            String(f.patch || '').split('\n').slice(0, 80).forEach(ln => {
                const cls = ln.startsWith('+') ? 'add' : ln.startsWith('-') ? 'del' : ln.startsWith('@@') ? 'hunk' : '';
                pre.append(h('div', { class: `cw-dl ${cls}`, text: ln }));
            });
            wrap.append(
                h('div', { class: 'cw-diff-file' },
                    h('div', { class: 'cw-diff-fhead' },
                        h('code', { text: f.filename }),
                        h('span', { class: 'cw-diff-stat' },
                            h('span', { class: 'add', text: `+${f.additions || 0}` }),
                            ' ',
                            h('span', { class: 'del', text: `-${f.deletions || 0}` })
                        )
                    ),
                    pre
                )
            );
        }
        body.replaceChildren(wrap);
    };
    if (!repo && w.body) {
        renderPatch([{ filename: w.attrs.file || 'diff', additions: (w.body.match(/^\+/gm) || []).length, deletions: (w.body.match(/^-/gm) || []).length, patch: w.body }], w.attrs.title || '', '');
        return box;
    }
    if (!repo) return null;
    body.append(loadingRow('Lade Commit-Diff …'));
    liveApi(`/github?kind=diff&repo=${encodeURIComponent(repo)}${sha ? `&sha=${encodeURIComponent(sha)}` : ''}`, { ghAuth: true })
        .then(d => { if (box.isConnected) renderPatch(d.files || [], d.message, d.author); })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 7. <github_pr repo="owner/name"/>
function buildGithubPr(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-list', { icon: 'merge', title: `Pull Requests · ${repo}`, meta: 'Live' });
    body.append(loadingRow('Lade Pull Requests …'));
    liveApi(`/github?kind=prs&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            if (!items.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine Pull Requests gefunden.' })); return; }
            body.replaceChildren(h('div', { class: 'cw-row-list' }, ...items.map(pr =>
                h('button', {
                    type: 'button',
                    class: 'cw-list-item',
                    onclick: () => openInSplitBrowser(pr.url)
                },
                h('i', { class: `cw-status-dot ${pr.merged ? 'purple' : pr.state === 'open' ? 'green' : 'red'}` }),
                h('div', { class: 'cw-li-main' },
                    h('strong', { text: `#${pr.number} ${pr.title}` }),
                    h('small', { text: `${pr.user || ''} · ${pr.head || ''} → ${pr.base || ''} · ${relTime(pr.updated_at)}` })
                )
                )
            )));
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 8. <github_issue repo="owner/name"/>
function buildGithubIssue(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-list', { icon: 'bug_report', title: `Issues · ${repo}`, meta: 'Live' });
    body.append(loadingRow('Lade Issues …'));
    liveApi(`/github?kind=issues&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            if (!items.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine Issues gefunden.' })); return; }
            body.replaceChildren(h('div', { class: 'cw-row-list' }, ...items.map(it =>
                h('button', { type: 'button', class: 'cw-list-item', onclick: () => openInSplitBrowser(it.url) },
                    h('i', { class: `cw-status-dot ${it.state === 'open' ? 'green' : 'purple'}` }),
                    h('div', { class: 'cw-li-main' },
                        h('strong', { text: `#${it.number} ${it.title}` }),
                        h('small', { text: [it.user, `${it.comments || 0} Kommentare`, relTime(it.updated_at), ...(it.labels || []).slice(0, 3)].filter(Boolean).join(' · ') })
                    )
                )
            )));
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 9. <github_release repo="owner/name"/>
function buildGithubRelease(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-list', { icon: 'new_releases', title: `Releases · ${repo}`, meta: 'Live' });
    body.append(loadingRow('Lade Releases …'));
    liveApi(`/github?kind=releases&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            if (!items.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Noch keine Releases veröffentlicht.' })); return; }
            body.replaceChildren(h('div', { class: 'cw-row-list' }, ...items.map(r =>
                h('div', { class: 'cw-rel-card' },
                    h('div', { class: 'cw-rel-head' },
                        h('strong', { text: r.name || r.tag }),
                        h('small', { text: `${r.tag}${r.prerelease ? ' · Pre-Release' : ''} · ${relTime(r.published_at)}` }),
                        h('a', { class: 'cw-mini-btn', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'))
                    ),
                    r.body ? h('p', { class: 'cw-pro-desc', text: r.body.slice(0, 360) }) : null
                )
            )));
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 10. <github_actions repo="owner/name"/>
function buildGithubActions(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-list', { icon: 'pending_actions', title: `GitHub Actions · ${repo}`, meta: 'CI/CD' });
    body.append(loadingRow('Lade Workflow-Läufe …'));
    liveApi(`/github?kind=actions&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            if (!items.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine Actions-Läufe gefunden.' })); return; }
            body.replaceChildren(h('div', { class: 'cw-row-list' }, ...items.map(run => {
                const c = run.conclusion === 'success' ? 'green' : run.conclusion === 'failure' ? 'red' : run.status === 'in_progress' ? 'yellow' : 'gray';
                return h('button', { type: 'button', class: 'cw-list-item', onclick: () => openInSplitBrowser(run.url) },
                    h('i', { class: `cw-status-dot ${c}` }),
                    h('div', { class: 'cw-li-main' },
                        h('strong', { text: `${run.name} · ${run.title || ''}` }),
                        h('small', { text: `${run.branch || ''} · ${run.conclusion || run.status} · ${relTime(run.updated_at)}` })
                    )
                );
            })));
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 11. <github_contributors repo="owner/name"/>
function buildGithubContributors(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-contrib', { icon: 'groups', title: `Contributors · ${repo}`, meta: 'Top Mitwirkende' });
    body.append(loadingRow('Lade Contributors …'));
    liveApi(`/github?kind=contributors&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            const max = Math.max(1, ...items.map(x => x.contributions || 0));
            body.replaceChildren(h('div', { class: 'cw-contrib-grid' }, ...items.map(u =>
                h('a', { class: 'cw-contrib-card', href: u.url, target: '_blank', rel: 'noopener noreferrer' },
                    h('img', { src: u.avatar, alt: '', referrerpolicy: 'no-referrer' }),
                    h('div', { class: 'cw-contrib-info' },
                        h('strong', { text: u.login }),
                        h('small', { text: `${fmtDe(u.contributions, 0)} Commits` }),
                        h('div', { class: 'cw-mini-bar' }, h('i', { style: { width: `${Math.max(4, Math.round(u.contributions / max * 100))}%` } }))
                    )
                )
            )));
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 12. <github_langs repo="owner/name"/>
function buildGithubLangs(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-langs', { icon: 'data_usage', title: `Sprachen · ${repo}`, meta: 'Code-Verteilung' });
    body.append(loadingRow('Lade Sprach-Statistik …'));
    liveApi(`/github?kind=langs&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            if (!items.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine Sprachen erkannt.' })); return; }
            const bar = h('div', { class: 'cw-lang-bar' }, ...items.map(l =>
                h('i', { style: { width: `${l.pct}%`, background: LANG_COLORS[l.name] || '#8b7cf6' }, title: `${l.name}: ${l.pct} %` })
            ));
            const leg = h('div', { class: 'cw-lang-leg' }, ...items.map(l =>
                h('span', {},
                    h('i', { class: 'cw-dot', style: { background: LANG_COLORS[l.name] || '#8b7cf6' } }),
                    h('b', { text: l.name }),
                    h('small', { text: `${l.pct} %` })
                )
            ));
            body.replaceChildren(bar, leg);
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 13. <github_commits repo="owner/name"/>
function buildGithubCommits(w) {
    const repo = cleanRepo(w);
    if (!repo) return null;
    const { box, body } = widgetShell('cw-gh-list', { icon: 'commit', title: `Commits · ${repo}`, meta: 'Verlauf' });
    body.append(loadingRow('Lade Commits …'));
    liveApi(`/github?kind=commits&repo=${encodeURIComponent(repo)}`, { ghAuth: true })
        .then(res => {
            if (!box.isConnected) return;
            const items = res.items || [];
            const diffHost = h('div', { class: 'cw-gh-file-inline hidden' });
            const list = h('div', { class: 'cw-row-list' }, ...items.map(c =>
                h('button', {
                    type: 'button',
                    class: 'cw-list-item',
                    onclick: async () => {
                        diffHost.classList.remove('hidden');
                        diffHost.replaceChildren(loadingRow(`Lade Diff ${c.sha} …`));
                        try {
                            const d = await liveApi(`/github?kind=diff&repo=${encodeURIComponent(repo)}&sha=${encodeURIComponent(c.fullSha)}`, { ghAuth: true });
                            const files = d.files || [];
                            diffHost.replaceChildren(
                                h('div', { class: 'cw-code-head' }, h('strong', { text: `${c.sha} · ${d.message}` })),
                                ...files.slice(0, 4).map(f => h('div', { class: 'cw-diff-fhead' }, h('code', { text: f.filename }), h('span', { class: 'cw-diff-stat', text: `+${f.additions} -${f.deletions}` })))
                            );
                        } catch (err) { diffHost.replaceChildren(errorRow(err.message)); }
                    }
                },
                h('code', { class: 'cw-sha', text: c.sha }),
                h('div', { class: 'cw-li-main' },
                    h('strong', { text: c.message }),
                    h('small', { text: `${c.author || ''} · ${relTime(c.date)}` })
                )
                )
            ));
            body.replaceChildren(list, diffHost);
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 14. <github_profile user="torvalds"/>
function buildGithubProfile(w) {
    const user = (w.attrs.user || w.attrs.username || parseLines(w.body)[0] || '').trim().replace(/^@/, '');
    if (!user) return null;
    const { box, body } = widgetShell('cw-gh-prof', { icon: 'person', title: `GitHub · @${user}`, meta: 'Profil' });
    body.append(loadingRow('Lade Entwicklerprofil …'));
    liveApi(`/github?kind=profile&user=${encodeURIComponent(user)}`, { ghAuth: true })
        .then(u => {
            if (!box.isConnected) return;
            body.replaceChildren(
                h('div', { class: 'cw-prof-top' },
                    u.avatar ? h('img', { class: 'cw-prof-av', src: u.avatar, alt: '', referrerpolicy: 'no-referrer' }) : null,
                    h('div', {},
                        h('strong', { text: u.name || u.login }),
                        h('small', { text: ['@' + u.login, u.location, u.company].filter(Boolean).join(' · ') }),
                        u.bio ? h('p', { class: 'cw-pro-desc', text: u.bio }) : null
                    )
                ),
                h('div', { class: 'cw-kv-strip' },
                    h('div', {}, h('b', { text: fmtDe(u.public_repos, 0) }), h('span', { text: 'Repos' })),
                    h('div', {}, h('b', { text: fmtDe(u.followers, 0) }), h('span', { text: 'Follower' })),
                    h('div', {}, h('b', { text: fmtDe(u.following, 0) }), h('span', { text: 'Folgt' }))
                ),
                u.repos?.length ? h('div', { class: 'cw-row-list' }, ...u.repos.map(r =>
                    h('button', { type: 'button', class: 'cw-list-item', onclick: () => openGithubPreview(`${u.login}/${r.name}`) },
                        ic('folder_code'),
                        h('div', { class: 'cw-li-main' },
                            h('strong', { text: r.name }),
                            h('small', { text: [r.language, `★ ${r.stars}`, r.description].filter(Boolean).join(' · ') })
                        )
                    )
                )) : null
            );
        })
        .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message)); });
    return box;
}

// 15. <code_sandbox title="...">HTML/CSS/JS</code_sandbox>
function buildCodeSandbox(w) {
    const initial = String(w.body || '').trim() || '<h3>Hallo Coden Sandbox</h3>';
    const { box, body } = widgetShell('cw-sandbox', { icon: 'terminal', title: w.attrs.title || 'Live Code-Sandbox', meta: 'HTML · CSS · JS' });
    const frame = h('iframe', { class: 'cw-sandbox-frame', sandbox: 'allow-scripts allow-forms', referrerpolicy: 'no-referrer', title: 'Sandbox' });
    const wrapDoc = (code) => /<html/i.test(code) ? code : `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;background:#18181c;color:#ececf1;margin:0;padding:16px}</style></head><body>${code}</body></html>`;
    frame.srcdoc = wrapDoc(initial);

    const ed = h('textarea', { class: 'cw-sandbox-ed hidden', rows: 8, value: initial });
    const runBtn = h('button', { type: 'button', class: 'cw-mini-btn primary', onclick: () => { frame.srcdoc = wrapDoc(ed.value); } }, ic('play_arrow'), ' Ausführen');
    const toggleBtn = h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { ed.classList.toggle('hidden'); } }, ic('code'), ' Code');
    body.append(h('div', { class: 'cw-pro-actions' }, runBtn, toggleBtn), ed, frame);
    return box;
}

registerWidgets({
    github_preview: buildGithubPreview,
    github_repo: buildGithubRepo,
    github_tree: buildGithubTree,
    github_file: buildGithubFile,
    github_readme: buildGithubReadme,
    github_diff: buildGithubDiff,
    github_pr: buildGithubPr,
    github_issue: buildGithubIssue,
    github_release: buildGithubRelease,
    github_actions: buildGithubActions,
    github_contributors: buildGithubContributors,
    github_langs: buildGithubLangs,
    github_commits: buildGithubCommits,
    github_profile: buildGithubProfile,
    code_sandbox: buildCodeSandbox
});

export {};
