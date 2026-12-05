// js/podcast-core.js – Reine Podcast-Logik (Zeitberechnung, Kapitel-Navigation, Skript-Parser).

export function estimateSegmentSeconds(text = '', speed = 1.0) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  if (!words) return 0;
  // Natürliches deutsches Sprechtempo ~ 142 Wörter/Minute
  const baseSec = (words / 142) * 60;
  const safeSpeed = Math.max(0.5, Math.min(2.0, Number(speed) || 1.0));
  return Math.max(1.5, Math.round((baseSec / safeSpeed) * 10) / 10);
}

export function computePodcastTimeline(podcast, speed = 1.0) {
  const segments = Array.isArray(podcast?.segments) ? podcast.segments : [];
  let cursor = 0;
  const items = segments.map((seg, index) => {
    const duration = Number.isFinite(seg.actualDuration) && seg.actualDuration > 0
      ? seg.actualDuration / Math.max(0.5, Math.min(2.0, Number(speed) || 1.0))
      : estimateSegmentSeconds(seg.text, speed);
    const start = cursor;
    cursor += duration;
    return {
      index,
      id: seg.id || `seg_${index + 1}`,
      speaker: seg.speaker || 'Coden',
      chapter: seg.chapter || '',
      start,
      end: cursor,
      duration
    };
  });

  const chapters = [];
  for (const item of items) {
    if (item.chapter && !chapters.some(c => c.title === item.chapter)) {
      chapters.push({ title: item.chapter, segmentIndex: item.index, start: item.start });
    }
  }
  if (!chapters.length && items.length) {
    chapters.push({ title: 'Episode', segmentIndex: 0, start: 0 });
  }

  return {
    totalSeconds: Math.round(cursor),
    items,
    chapters
  };
}

export function formatTimeMMSS(totalSeconds = 0) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function parseCustomScript(rawText = '', title = 'Eigener Podcast') {
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
  const segments = [];
  let currentChapter = 'Einstieg';
  for (const line of lines) {
    if (line.startsWith('#')) {
      currentChapter = line.replace(/^#+\s*/, '').trim().slice(0, 60) || currentChapter;
      continue;
    }
    const m = line.match(/^([A-Za-zÄÖÜäöüß0-9 _-]{2,24}):\s*(.+)$/);
    const speaker = m ? m[1].trim() : (segments.length % 2 === 0 ? 'Mira' : 'Jonas');
    const text = (m ? m[2] : line).trim();
    if (!text) continue;
    segments.push({
      id: `seg_${segments.length + 1}`,
      speaker,
      voice: /jonas|max|leon|lukas|tim/i.test(speaker) ? 'onyx' : 'nova',
      chapter: currentChapter,
      text
    });
  }
  return {
    id: 'pod_' + Date.now().toString(36),
    title: String(title || 'Eigener Podcast').slice(0, 120),
    subtitle: 'Aus deinem Text erstellt',
    summary: segments[0]?.text?.slice(0, 180) || '',
    segments
  };
}
