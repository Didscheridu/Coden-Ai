// server/gemini-live.js – Server-seitige WebSocket-Brücke für Gemini 4 Live (gemini-4-live)
// Nutzt @google/genai (v1beta + User-Agent: aistudio-build) serverseitig, sodass kein API-Key im Browser landet.
const { GoogleGenAI, Modality, Type } = require('@google/genai');
const { WebSocketServer } = require('ws');
const { verifyIdToken } = require('./auth');

const LIVE_MODEL = 'gemini-4-live';
const VALID_VOICES = new Set(['Aoede', 'Kore', 'Puck', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Zephyr']);

let cachedLiveAi = null;
let cachedApiKey = '';

function getLiveAi() {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedLiveAi || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });
  }
  return cachedLiveAi;
}

function buildToolDeclarations(mode = 'chat') {
  const base = [
    {
      name: 'idee_festhalten',
      description: 'Hält eine kurze Idee, einen Merksatz oder eine wichtige Erkenntnis (max. 18 Wörter) auf dem Board fest.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          text: { type: Type.STRING, description: 'Kurzer, klarer Satz oder Merksatz.' }
        },
        required: ['text']
      }
    }
  ];

  if (mode === 'whiteboard') {
    base.push(
      {
        name: 'tafel_schreiben',
        description: 'PFLICHT-WERKZEUG: Schreibt live mit Codens animiertem Stift auf das gemeinsame weiße Notizbuchblatt. Rufe dieses Werkzeug SOFORT im selben Zug auf, sobald du sagst „Jetzt schreibe ich …“, „Ich notiere …“ oder einen Schritt, eine Formel oder einen Merksatz erklärst. Sag niemals, dass du etwas aufschreibst, ohne tafel_schreiben aufzurufen!',
        parameters: {
          type: Type.OBJECT,
          properties: {
            text: { type: Type.STRING, description: 'Der Text oder die Formel, die Coden live auf die Tafel schreibt (kurz, klar, max. 220 Zeichen).' },
            kind: { type: Type.STRING, description: 'Art des Eintrags: heading, step, formula, note oder body.' },
            color: { type: Type.STRING, description: 'Optionale Stiftfarbe: blue, emerald, amber, rose oder ink.' }
          },
          required: ['text']
        }
      },
      {
        name: 'tafel_markieren',
        description: 'Markiert, unterstreicht oder umkreist live eine wichtige Stelle auf dem Blatt – entweder eigenen Text (targetText) ODER handgeschriebene Stellen des Nutzers (target: "user" mit optionalen Prozent-Koordinaten xPercent, yPercent, widthPercent, heightPercent). Zeichnet eine saubere Marker-Linie ohne Kasten.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            targetText: { type: Type.STRING, description: 'Kurzes Schlüsselwort aus Codens Text auf dem Blatt (optional wenn target="user").' },
            target: { type: Type.STRING, description: 'text (Standard) oder user (markiert direkt die Handschrift/Zeichnung des Nutzers).' },
            style: { type: Type.STRING, description: 'highlight (Textmarker), underline (Unterstreichen), circle (Einkreisen) oder arrow (Pfeil).' },
            color: { type: Type.STRING, description: 'amber, blue, emerald oder rose.' },
            xPercent: { type: Type.NUMBER, description: 'Optional: X-Position 0..100 für Nutzer-Handschrift.' },
            yPercent: { type: Type.NUMBER, description: 'Optional: Y-Position 0..100 für Nutzer-Handschrift.' },
            widthPercent: { type: Type.NUMBER, description: 'Optional: Breite 5..60 für Nutzer-Handschrift.' },
            heightPercent: { type: Type.NUMBER, description: 'Optional: Höhe 4..30 für Nutzer-Handschrift.' }
          }
        }
      },
      {
        name: 'tafel_radieren',
        description: 'Radiert einen eigenen, von Coden geschriebenen Eintrag sauber vom Blatt aus (die Handschrift des Nutzers bleibt unberührt). Ideal bei Korrekturen oder wenn Platz gebraucht wird.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            targetText: { type: Type.STRING, description: 'Textteil des eigenen Eintrags, "last" für den letzten Eintrag oder "all_coden" für alle eigenen Einträge.' }
          },
          required: ['targetText']
        }
      },
      {
        name: 'tafel_loeschen',
        description: 'Beginnt eine neue saubere weiße Seite im Notizbuch oder leert die Seite für ein neues Thema.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            mode: { type: Type.STRING, description: 'new_page (neue Seite anlegen) oder clear (aktuelle Seite leeren).' },
            title: { type: Type.STRING, description: 'Überschrift der neuen Seite (optional).' }
          }
        }
      },
      {
        name: 'seite_lesen',
        description: 'Fordert sofort ein frisches Bild der aktuellen weißen Notizbuchseite an, um die Handschrift des Nutzers genau zu sehen und markieren zu können.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            focus: { type: Type.STRING, description: 'Worauf besonders geachtet werden soll (optional).' }
          }
        }
      }
    );
  }

  return base;
}

function safeSend(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (_) {}
  }
}

function attachLiveWebSocket(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 6 * 1024 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws/live') return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    let session = null;
    let closed = false;
    let initialized = false;
    let authedUser = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (session) {
        try { session.close(); } catch (_) {}
        session = null;
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw || ''));
      } catch (_) {
        return;
      }

      if (msg.type === 'init' && !initialized) {
        initialized = true;

        // Auth-Prüfung (Firebase ID Token)
        const token = String(msg.authToken || '').trim();
        if (token) {
          try {
            authedUser = await verifyIdToken(token);
          } catch (err) {
            safeSend(ws, { type: 'error', error: 'Anmeldung abgelaufen. Bitte kurz neu anmelden.' });
            ws.close(4001, 'Unauthorized');
            return;
          }
        } else {
          safeSend(ws, { type: 'error', error: 'Bitte melde dich an, um Gemini 4 Live zu nutzen.' });
          ws.close(4001, 'Unauthorized');
          return;
        }

        const ai = getLiveAi();
        if (!ai) {
          safeSend(ws, {
            type: 'error',
            code: 'LIVE_NOT_CONFIGURED',
            error: 'GEMINI_API_KEY ist auf dem Server noch nicht gesetzt.'
          });
          ws.close(4002, 'Live API key missing');
          return;
        }

        const voice = VALID_VOICES.has(msg.voice) ? msg.voice : 'Aoede';
        const mode = msg.mode === 'whiteboard' ? 'whiteboard' : 'chat';
        const systemPrompt = String(msg.systemInstruction || '').slice(0, 14000);
        const toolDecls = buildToolDeclarations(mode);

        try {
          session = await ai.live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: voice }
                }
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
              tools: [{ functionDeclarations: toolDecls }]
            },
            callbacks: {
              onopen: () => {},
              onmessage: (serverMsg) => {
                if (closed) return;
                safeSend(ws, { type: 'serverMessage', data: serverMsg });
              },
              onerror: (err) => {
                if (closed) return;
                safeSend(ws, { type: 'error', error: err?.message || 'Gemini 4 Live Verbindungsfehler.' });
              },
              onclose: (ev) => {
                if (closed) return;
                safeSend(ws, { type: 'closed', code: ev?.code || 1000, reason: ev?.reason || '' });
                try { ws.close(1000, 'Upstream closed'); } catch (_) {}
              }
            }
          });
          if (!closed) {
            safeSend(ws, { type: 'setupComplete', model: LIVE_MODEL, uid: authedUser?.uid || '' });
          }
        } catch (err) {
          safeSend(ws, { type: 'error', error: err?.message || 'Gemini 4 Live konnte nicht gestartet werden.' });
          try { ws.close(1011, 'Connect failed'); } catch (_) {}
        }
        return;
      }

      if (!session || closed) return;

      try {
        if (msg.type === 'audio' && typeof msg.data === 'string') {
          session.sendRealtimeInput({
            audio: { data: msg.data, mimeType: msg.mimeType || 'audio/pcm;rate=16000' }
          });
        } else if (msg.type === 'video' && typeof msg.data === 'string') {
          session.sendRealtimeInput({
            video: { data: msg.data, mimeType: msg.mimeType || 'image/jpeg' }
          });
        } else if (msg.type === 'clientContent' && Array.isArray(msg.turns)) {
          session.sendClientContent({
            turns: msg.turns,
            turnComplete: msg.turnComplete !== false
          });
        } else if (msg.type === 'toolResponse' && Array.isArray(msg.functionResponses)) {
          session.sendToolResponse({
            functionResponses: msg.functionResponses
          });
        }
      } catch (err) {
        safeSend(ws, { type: 'error', error: err?.message || 'Übertragungsfehler in der Live-Sitzung.' });
      }
    });
  });

  return wss;
}

module.exports = { attachLiveWebSocket, LIVE_MODEL, buildToolDeclarations };
