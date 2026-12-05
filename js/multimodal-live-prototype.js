// js/multimodal-live-prototype.js – Gemini Live Client mit Dual-Transport:
// 1) Serverseitige WebSocket-Brücke (/ws/live) für Node/Cloud Run
// 2) Direkter Google Bidi-WebSocket via Ephemeral Token (POST /api/live-token) für Vercel Serverless
// 3) Sauberer Hands-Free Voice-Fallback (opts.onFallbackVoice), falls kein Live-Key verfügbar ist.
import { Storage } from './storage.js';
import { auth } from './auth.js';
import { LiveWaves } from './live-waves.js';

const DIRECT_LIVE_MODELS = [
    'models/gemini-2.5-flash-native-audio-preview-12-2025',
    'models/gemini-2.0-flash-exp'
];

function buildDirectToolDeclarations(mode) {
    if (mode === 'whiteboard') {
        return [{
            functionDeclarations: [
                {
                    name: 'tafel_schreiben',
                    description: 'PFLICHT-WERKZEUG: Schreibt mit animiertem Stift live auf das gemeinsame weiße Blatt. Immer SOFORT aufrufen, sobald du sagst „Jetzt schreibe ich …“, „Ich notiere …“ oder einen Schritt/Merksatz erklärst.',
                    parameters: {
                        type: 'OBJECT',
                        properties: {
                            text: { type: 'STRING', description: 'Kurzer, klarer Text oder Formel (max. 240 Zeichen).' },
                            kind: { type: 'STRING', enum: ['heading', 'step', 'formula', 'note', 'body'] },
                            color: { type: 'STRING', enum: ['ink', 'blue', 'emerald', 'amber', 'rose'] }
                        },
                        required: ['text']
                    }
                },
                {
                    name: 'tafel_markieren',
                    description: 'Markiert eine wichtige Stelle (eigenen Text oder Handschrift des Nutzers) sauber ohne Kasten.',
                    parameters: {
                        type: 'OBJECT',
                        properties: {
                            targetText: { type: 'STRING', description: 'Wort/Formel oder kurze Beschreibung der Stelle.' },
                            target: { type: 'STRING', enum: ['text', 'user'] },
                            style: { type: 'STRING', enum: ['highlight', 'underline', 'circle', 'arrow'] },
                            color: { type: 'STRING', enum: ['amber', 'emerald', 'rose', 'blue'] },
                            xPercent: { type: 'NUMBER' },
                            yPercent: { type: 'NUMBER' },
                            widthPercent: { type: 'NUMBER' },
                            heightPercent: { type: 'NUMBER' }
                        }
                    }
                },
                {
                    name: 'tafel_radieren',
                    description: 'Radiert einen eigenen vorherigen Eintrag von Coden wieder aus. Handschrift des Nutzers bleibt erhalten.',
                    parameters: {
                        type: 'OBJECT',
                        properties: {
                            targetText: { type: 'STRING', description: '"last", "all" oder ein Suchwort aus Codens Eintrag.' }
                        }
                    }
                },
                {
                    name: 'tafel_loeschen',
                    description: 'Legt eine neue weiße Seite an (mode: "new_page") oder leert die aktuelle Seite (mode: "clear").',
                    parameters: {
                        type: 'OBJECT',
                        properties: {
                            mode: { type: 'STRING', enum: ['clear', 'new_page'] },
                            title: { type: 'STRING' }
                        },
                        required: ['mode']
                    }
                },
                {
                    name: 'seite_lesen',
                    description: 'Fordert einen frischen Snapshot der aktuellen Notizbuchseite an.',
                    parameters: { type: 'OBJECT', properties: {} }
                }
            ]
        }];
    }
    return [{
        functionDeclarations: [{
            name: 'idee_festhalten',
            description: 'Hält eine gute Idee auf dem gemeinsamen Brainstorm-Board fest.',
            parameters: {
                type: 'OBJECT',
                properties: {
                    text: { type: 'STRING', description: 'Kurzer Satz (max. 15 Wörter).' }
                },
                required: ['text']
            }
        }]
    }];
}

export class MultimodalLivePrototype {
    constructor() {
        this.websocket = null;
        this.transportMode = 'proxy'; // 'proxy' (/ws/live) | 'direct' (Google Bidi via /api/live-token)
        this.connectTimer = null;
        this.inputAudioContext = null;
        this.outputAudioContext = null;
        this.mediaStream = null;
        this.audioProcessor = null;
        this.analyser = null;
        this.dataArray = null;
        this.outAnalyser = null;
        this.outData = null;
        this.activeSources = new Set();
        this.isSessionActive = false;
        this.currentStatus = 'Disconnected';
        this.lastSpeakTime = null;

        this.INPUT_SAMPLE_RATE = 16000;
        this.OUTPUT_SAMPLE_RATE = 24000;

        this.setupCompleteReceived = false;
        this.nextPlaybackTime = 0;
        this.chatHistory = [];
        this.currentScreenText = '';
        this.isNewAITurn = true;
        this.ideas = [];
        this.waves = null;
        this.userLevel = 0;
        this.opts = {};
        this._authToken = '';
        this._directAttemptIdx = 0;
        this._fallbackTriggered = false;
    }

    // Bild an Gemini Live schicken (Canvas/Tafel/Heftseite)
    sendImage(dataUrl) {
        if (!this.isSessionActive || !this.setupCompleteReceived || !this.websocket || this.websocket.readyState !== 1) return false;
        const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
        if (!m) return false;
        try {
            if (this.transportMode === 'direct') {
                this.websocket.send(JSON.stringify({
                    realtimeInput: {
                        mediaChunks: [{ mimeType: m[1], data: m[2] }]
                    }
                }));
            } else {
                this.websocket.send(JSON.stringify({
                    type: 'video',
                    mimeType: m[1],
                    data: m[2]
                }));
            }
            return true;
        } catch (_) {
            return false;
        }
    }

    // Kontext-Hinweis senden (optional ohne sofortige Antwort)
    sendNote(text, turnComplete = false) {
        if (!this.isSessionActive || !this.setupCompleteReceived || !this.websocket || this.websocket.readyState !== 1) return false;
        try {
            const payload = this.transportMode === 'direct'
                ? {
                    clientContent: {
                        turns: [{ role: 'user', parts: [{ text: String(text).slice(0, 4000) }] }],
                        turnComplete: !!turnComplete
                    }
                }
                : {
                    type: 'clientContent',
                    turns: [{ role: 'user', parts: [{ text: String(text).slice(0, 4000) }] }],
                    turnComplete: !!turnComplete
                };
            this.websocket.send(JSON.stringify(payload));
            return true;
        } catch (_) {
            return false;
        }
    }

    // ---------- Brainstorm-Board ----------
    addIdea(text, by = 'me') {
        text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        if (!text || this.ideas.length >= 60) return false;
        if (this.ideas.some(i => i.text.toLowerCase() === text.toLowerCase())) return false;
        this.ideas.push({ text, by });
        this.renderIdeas();
        return true;
    }

    renderIdeas() {
        const box = document.getElementById('live-ideas');
        if (!box) return;
        box.replaceChildren();
        if (!this.ideas.length) {
            const e = document.createElement('div');
            e.className = 'live-empty';
            e.textContent = 'Noch keine Ideen. Sprich einfach drauflos.';
            box.append(e);
            return;
        }
        this.ideas.forEach((it, i) => {
            const row = document.createElement('div');
            row.className = 'live-idea ' + it.by;
            const t = document.createElement('span');
            t.className = 't';
            const w = document.createElement('span');
            w.className = 'who';
            w.textContent = it.by === 'ai' ? 'Coden' : 'Du';
            t.append(w, document.createTextNode(it.text));
            const x = document.createElement('button');
            x.type = 'button';
            x.setAttribute('aria-label', 'Entfernen');
            const ic = document.createElement('span');
            ic.className = 'material-symbols-outlined';
            ic.style.fontSize = '18px';
            ic.textContent = 'close';
            x.append(ic);
            x.onclick = () => { this.ideas.splice(i, 1); this.renderIdeas(); };
            row.append(t, x);
            box.append(row);
        });
        box.scrollTop = box.scrollHeight;
    }

    stopAudioPlayback() {
        for (const src of this.activeSources) {
            try { src.stop(); } catch (_) {}
        }
        this.activeSources.clear();
        if (this.outputAudioContext) {
            this.nextPlaybackTime = this.outputAudioContext.currentTime;
        } else {
            this.nextPlaybackTime = 0;
        }
    }

    _buildSystemPrompt() {
        const settings = Storage.getSettings() || {};
        const userName = settings.userName || 'Gast';
        let historyString = '';
        if (this.chatHistory && this.chatHistory.length > 0) {
            historyString = '\n\n--- DEIN GEDÄCHTNIS (BISHERIGER CHAT) ---\n';
            const recentHistory = this.chatHistory.slice(-15);
            recentHistory.forEach(msg => {
                let cleanText = String(msg.text || '').replace('📞 *KI im Live-Call:* ', '');
                cleanText = cleanText.replace(/BILD_WURDE_AUSGEBLENDET/g, '');
                cleanText = cleanText.replace(/data:image\/[^"'\)\]]+/g, '');
                cleanText = cleanText.replace(/<div style="position: relative;[\s\S]*?<\/div>/g, '[Ein Bild wurde generiert]');
                historyString += `${msg.isUser ? 'Nutzer' : 'Du'}: ${cleanText}\n`;
            });
            historyString += '-----------------------------------\nNutze dieses Wissen sinnvoll!';
        }

        if (this.opts.system) return this.opts.system + historyString;
        return `Du bist "Coden", eine kluge, ruhige und empathische KI (wie ein echtes zweites Hirn).
Sprich den Nutzer "${userName}" persönlich an.
WICHTIGE REGELN:
1. Du sprichst per Stimme mit Gemini Live. Antworte in kurzen, natürlichen, lebendigen Sätzen auf Deutsch.
2. Erkläre Konzepte anschaulich und stelle hilfreiche Rückfragen.
3. Wenn eine gute Idee entsteht oder etwas festgehalten werden soll, rufe idee_festhalten mit einem kurzen Satz auf (max. 15 Wörter).${historyString}`;
    }

    _selectedVoice() {
        const voiceSelect = document.getElementById('live-voice-selector');
        return this.opts.voice || (voiceSelect ? voiceSelect.value : 'Aoede');
    }

    async initSession(liveCallBtn, liveStatusIndicator, chatHistory = [], opts = {}) {
        if (this.isSessionActive) return;
        this.opts = opts || {};
        this.chatHistory = chatHistory;
        this.currentScreenText = '';
        this.isNewAITurn = true;
        this.ideas = [];
        this.userLevel = 0;
        this._directAttemptIdx = 0;
        this._fallbackTriggered = false;
        this.setupCompleteReceived = false;
        this.renderIdeas();

        const headless = !!this.opts.headless;
        const callModal = document.getElementById('live-call-modal');
        const endCallBtn = document.getElementById('end-call-btn');

        if (!headless) {
            const form = document.getElementById('live-add');
            if (form) {
                form.onsubmit = (e) => {
                    e.preventDefault();
                    const inp = document.getElementById('live-add-input');
                    if (this.addIdea(inp.value, 'me')) inp.value = '';
                };
            }
            if (callModal) {
                callModal.classList.remove('hidden');
                callModal.classList.toggle('compact', !!this.opts.compact);
                callModal.classList.toggle('study', !!this.opts.system);
            }
            const boardHead = document.querySelector('#live-call-modal .live-board-head');
            if (boardHead) {
                if (!boardHead.dataset.orig) boardHead.dataset.orig = boardHead.innerHTML;
                if (this.opts.boardTitle) boardHead.textContent = this.opts.boardTitle;
                else boardHead.innerHTML = boardHead.dataset.orig;
            }
            const cv = document.getElementById('live-waves');
            if (cv) {
                this.waves?.stop();
                this.waves = new LiveWaves(cv);
                this.waves.start();
            }
            if (endCallBtn) endCallBtn.onclick = () => this.stopSession(liveCallBtn, liveStatusIndicator);
        }

        this.updateCallUI('Verbinde mit Gemini Live …', false, 'connecting');

        let authToken = '';
        try {
            if (auth?.currentUser) {
                authToken = await auth.currentUser.getIdToken();
            }
        } catch (_) {}
        this._authToken = authToken;

        if (!authToken) {
            if (typeof this.opts.onFallbackVoice === 'function') {
                this._triggerFallbackVoice('Kein Live-Token – wechsle in direkten Sprachmodus.', liveCallBtn, liveStatusIndicator);
                return;
            }
            this.updateCallUI('Bitte melde dich an, um Live zu starten.', false, 'error');
            setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 2500);
            return;
        }

        // Schritt 1: Versuche lokalen / Cloud Run WebSocket-Proxy (/ws/live) mit schnellem 2,5s-Timeout
        this._connectViaProxy(authToken, liveCallBtn, liveStatusIndicator);
    }

    _clearConnectTimer() {
        if (this.connectTimer) {
            clearTimeout(this.connectTimer);
            this.connectTimer = null;
        }
    }

    _connectViaProxy(authToken, liveCallBtn, liveStatusIndicator) {
        this.transportMode = 'proxy';
        this.isSessionActive = true;
        this.setupCompleteReceived = false;
        const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const endpoint = `${wsProto}//${location.host}/ws/live`;

        let switched = false;
        const escalateToDirect = () => {
            if (switched || this.setupCompleteReceived || !this.isSessionActive) return;
            switched = true;
            this._clearConnectTimer();
            try { this.websocket?.close(); } catch (_) {}
            this.websocket = null;
            this._connectViaEphemeralToken(authToken, liveCallBtn, liveStatusIndicator);
        };

        this._clearConnectTimer();
        this.connectTimer = setTimeout(escalateToDirect, 2500);

        try {
            const ws = new WebSocket(endpoint);
            this.websocket = ws;
            ws.onopen = (e) => {
                if (this.websocket !== ws) return;
                this.handleOpenProxy(e, authToken, liveCallBtn, liveStatusIndicator);
            };
            ws.onmessage = (e) => {
                if (this.websocket !== ws) return;
                this.handleMessage(e, liveCallBtn, liveStatusIndicator, escalateToDirect);
            };
            ws.onerror = () => {
                if (this.websocket !== ws) return;
                if (!this.setupCompleteReceived) escalateToDirect();
                else this.handleError(null, liveCallBtn, liveStatusIndicator);
            };
            ws.onclose = (e) => {
                if (this.websocket !== ws) return;
                if (!this.setupCompleteReceived) escalateToDirect();
                else this.handleClose(e, liveCallBtn, liveStatusIndicator);
            };
        } catch (_) {
            escalateToDirect();
        }
    }

    async _connectViaEphemeralToken(authToken, liveCallBtn, liveStatusIndicator) {
        if (!this.isSessionActive) return;
        this.transportMode = 'direct';
        this.updateCallUI('Starte direkte Gemini-Live-Verbindung …', false, 'connecting');

        let token = '';
        try {
            const res = await fetch('/api/live-token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${authToken}`
                },
                body: JSON.stringify({})
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data?.token) {
                token = String(data.token);
            }
        } catch (_) {}

        if (!token) {
            this._triggerFallbackVoice('Direktes Sprach-Lernen aktiv', liveCallBtn, liveStatusIndicator);
            return;
        }

        const model = DIRECT_LIVE_MODELS[this._directAttemptIdx] || DIRECT_LIVE_MODELS[0];
        const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`;

        let failed = false;
        const onDirectFail = () => {
            if (failed || this.setupCompleteReceived || !this.isSessionActive) return;
            failed = true;
            this._clearConnectTimer();
            try { this.websocket?.close(); } catch (_) {}
            this.websocket = null;
            if (this._directAttemptIdx + 1 < DIRECT_LIVE_MODELS.length) {
                this._directAttemptIdx++;
                this._connectViaEphemeralToken(authToken, liveCallBtn, liveStatusIndicator);
            } else {
                this._triggerFallbackVoice('Sprach-Lernen aktiv', liveCallBtn, liveStatusIndicator);
            }
        };

        this._clearConnectTimer();
        this.connectTimer = setTimeout(onDirectFail, 4500);

        try {
            const ws = new WebSocket(url);
            this.websocket = ws;
            ws.onopen = async () => {
                if (this.websocket !== ws) return;
                this.currentStatus = 'Handshake';
                this.setupCompleteReceived = false;
                this.lastSpeakTime = null;
                this.nextPlaybackTime = 0;

                const setupFrame = {
                    setup: {
                        model,
                        generationConfig: {
                            responseModalities: ['AUDIO'],
                            speechConfig: {
                                voiceConfig: {
                                    prebuiltVoiceConfig: { voiceName: this._selectedVoice() }
                                }
                            }
                        },
                        systemInstruction: {
                            parts: [{ text: this._buildSystemPrompt() }]
                        },
                        tools: buildDirectToolDeclarations(this.opts.mode || 'chat'),
                        inputAudioTranscription: {},
                        outputAudioTranscription: {}
                    }
                };
                try { ws.send(JSON.stringify(setupFrame)); } catch (_) { onDirectFail(); return; }
                await this._setupAudioPipeline(liveCallBtn, liveStatusIndicator);
            };
            ws.onmessage = (e) => {
                if (this.websocket !== ws) return;
                this.handleMessage(e, liveCallBtn, liveStatusIndicator, onDirectFail);
            };
            ws.onerror = () => {
                if (this.websocket !== ws) return;
                if (!this.setupCompleteReceived) onDirectFail();
                else this.handleError(null, liveCallBtn, liveStatusIndicator);
            };
            ws.onclose = (e) => {
                if (this.websocket !== ws) return;
                if (!this.setupCompleteReceived) onDirectFail();
                else this.handleClose(e, liveCallBtn, liveStatusIndicator);
            };
        } catch (_) {
            onDirectFail();
        }
    }

    _triggerFallbackVoice(reason, liveCallBtn, liveStatusIndicator) {
        if (this._fallbackTriggered) return;
        this._fallbackTriggered = true;
        const cb = this.opts.onFallbackVoice;
        // Stop WS/Audio resources cleanly without firing onEnd if caller takes over with voice loop
        this._clearConnectTimer();
        if (this.websocket) { try { this.websocket.close(); } catch (_) {} this.websocket = null; }
        this._releaseAudio();
        this.isSessionActive = false;
        this.setupCompleteReceived = false;

        if (typeof cb === 'function') {
            try { cb(reason); } catch (_) {}
            return;
        }
        this.updateCallUI(reason || 'Live-Verbindung nicht erreichbar.', false, 'error');
        setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 2600);
    }

    async handleOpenProxy(event, authToken, liveCallBtn, liveStatusIndicator) {
        this.isSessionActive = true;
        this.currentStatus = 'Handshake';
        this.setupCompleteReceived = false;
        this.lastSpeakTime = null;
        this.nextPlaybackTime = 0;

        this.updateCallUI('Starte Gemini Live …', false, 'connecting');

        try {
            this.websocket.send(JSON.stringify({
                type: 'init',
                authToken,
                voice: this._selectedVoice(),
                mode: this.opts.mode || 'chat',
                systemInstruction: this._buildSystemPrompt()
            }));
        } catch (_) {}

        await this._setupAudioPipeline(liveCallBtn, liveStatusIndicator);
    }

    async _setupAudioPipeline(liveCallBtn, liveStatusIndicator) {
        if (this.mediaStream && this.inputAudioContext && this.outputAudioContext) return;
        try {
            this.mediaStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    sampleRate: this.INPUT_SAMPLE_RATE,
                    channelCount: 1,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });

            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            this.inputAudioContext = new AudioCtx({ sampleRate: this.INPUT_SAMPLE_RATE });
            this.outputAudioContext = new AudioCtx({ sampleRate: this.OUTPUT_SAMPLE_RATE });
            if (this.inputAudioContext.state === 'suspended') await this.inputAudioContext.resume();
            if (this.outputAudioContext.state === 'suspended') await this.outputAudioContext.resume();

            this.analyser = this.inputAudioContext.createAnalyser();
            this.analyser.fftSize = 256;
            this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);

            this.outAnalyser = this.outputAudioContext.createAnalyser();
            this.outAnalyser.fftSize = 256;
            this.outAnalyser.connect(this.outputAudioContext.destination);
            this.outData = new Uint8Array(this.outAnalyser.frequencyBinCount);

            const workletCode = `
            class PCMProcessor extends AudioWorkletProcessor {
                process(inputs) {
                    const input = inputs[0];
                    if (input && input.length > 0) {
                        const inputData = input[0];
                        const int16PCM = new Int16Array(inputData.length);
                        for (let i = 0; i < inputData.length; i++) {
                            let s = Math.max(-1, Math.min(1, inputData[i]));
                            int16PCM[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
                        }
                        this.port.postMessage(int16PCM.buffer);
                    }
                    return true;
                }
            }
            registerProcessor('pcm-processor', PCMProcessor);
            `;
            const blob = new Blob([workletCode], { type: 'application/javascript' });
            const workletUrl = URL.createObjectURL(blob);
            await this.inputAudioContext.audioWorklet.addModule(workletUrl);
            URL.revokeObjectURL(workletUrl);

            this.audioProcessor = new AudioWorkletNode(this.inputAudioContext, 'pcm-processor');
            this.audioProcessor.port.onmessage = (e) => this.processAudioInput(e.data);

            const source = this.inputAudioContext.createMediaStreamSource(this.mediaStream);
            source.connect(this.analyser);
            this.analyser.connect(this.audioProcessor);

            this.visualizeUserAudio();
        } catch (_) {
            // Mikrofon nicht erlaubt oder nicht vorhanden – Session trotzdem nicht hart abbrechen, falls Fallback existiert
            this.updateCallUI('Mikrofon nicht verfügbar – Text/Fallback aktiv', false, 'listening');
        }
    }

    async handleMessage(event, liveCallBtn, liveStatusIndicator, onPreSetupError) {
        let envelope;
        try {
            let rawData = event.data;
            if (rawData instanceof Blob) rawData = await rawData.text();
            envelope = JSON.parse(rawData);
        } catch (_) {
            return;
        }

        if (envelope.type === 'error') {
            if (!this.setupCompleteReceived && typeof onPreSetupError === 'function') {
                onPreSetupError();
                return;
            }
            this.updateCallUI(envelope.error || 'Live-Verbindung fehlgeschlagen.', false, 'error');
            setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 3200);
            return;
        }

        if (envelope.type === 'closed') {
            if (!this.setupCompleteReceived && typeof onPreSetupError === 'function') {
                onPreSetupError();
                return;
            }
            this.stopSession(liveCallBtn, liveStatusIndicator);
            return;
        }

        // Sowohl Proxy (`type: 'setupComplete'`) als auch direktes Google Bidi (`setupComplete: {}`)
        if (envelope.type === 'setupComplete' || envelope.setupComplete !== undefined) {
            this._clearConnectTimer();
            this.setupCompleteReceived = true;
            this.currentStatus = 'Listening';
            this.updateCallUI('Höre zu …', false, 'listening');

            const greet = this.opts.greeting || 'Hallo Coden! Ich bin im Live-Modus. Begrüße mich kurz und freundlich auf Deutsch und frag, woran wir arbeiten wollen.';
            this.sendNote(greet, true);
            try { this.opts.onReady?.(this); } catch (_) {}
            return;
        }

        const data = envelope.type === 'serverMessage' ? envelope.data : envelope;
        if (!data || typeof data !== 'object') return;

        // Barge-In: Nutzer unterbricht Coden -> sofort Audio-Queue leeren
        if (data.serverContent?.interrupted) {
            this.stopAudioPlayback();
            this.currentStatus = 'Listening';
            this.updateCallUI('Höre zu …', false, 'listening');
        }

        // Live-Transkriptionen (Input & Output)
        const inTx = data.serverContent?.inputTranscription?.text;
        if (inTx && inTx.trim()) {
            try { this.opts.onTranscript?.({ role: 'user', text: inTx.trim() }); } catch (_) {}
        }
        const outTx = data.serverContent?.outputTranscription?.text;
        if (outTx && outTx.trim()) {
            try { this.opts.onTranscript?.({ role: 'ai', text: outTx.trim() }); } catch (_) {}
        }

        // Werkzeugaufrufe (Whiteboard: tafel_schreiben, tafel_markieren, tafel_radieren, seite_lesen, idee_festhalten)
        if (data.toolCall?.functionCalls) {
            const responses = [];
            for (const fc of data.toolCall.functionCalls) {
                let result = { ok: false };
                try {
                    if (typeof this.opts.onToolCall === 'function') {
                        const custom = await this.opts.onToolCall(fc);
                        if (custom !== undefined) {
                            result = typeof custom === 'object' ? custom : { ok: !!custom };
                        }
                    }
                    if (fc.name === 'idee_festhalten' && !result.ok) {
                        result = { ok: this.addIdea(fc.args?.text, 'ai') };
                    }
                } catch (err) {
                    result = { ok: false, error: err?.message || 'Tool-Fehler' };
                }
                responses.push({ id: fc.id, name: fc.name, response: result });
            }
            try {
                const payload = this.transportMode === 'direct'
                    ? { toolResponse: { functionResponses: responses } }
                    : { type: 'toolResponse', functionResponses: responses };
                this.websocket.send(JSON.stringify(payload));
            } catch (_) {}
            return;
        }

        // Audio- und Text-Teile von Gemini Live
        if (data.serverContent?.modelTurn?.parts) {
            for (const part of data.serverContent.modelTurn.parts) {
                if (part.text && !part.thought) {
                    if (this.isNewAITurn) { this.currentScreenText = ''; this.isNewAITurn = false; }
                    this.currentScreenText += part.text;
                }

                if (part.inlineData?.data && this.outputAudioContext) {
                    this.currentStatus = 'Speaking';
                    this.updateCallUI('Coden spricht …', true, 'speaking');
                    this.enqueuePcm24k(part.inlineData.data);
                }
            }
        }

        if (data.serverContent?.turnComplete) {
            if (this.currentScreenText && this.currentScreenText.trim().length > 0) {
                document.dispatchEvent(new CustomEvent('liveAITurnComplete', { detail: this.currentScreenText.trim() }));
                this.currentScreenText = '';
            }
            try { this.opts.onTurnComplete?.(); } catch (_) {}
            this.isNewAITurn = true;
            if (this.currentStatus !== 'Speaking') {
                this.currentStatus = 'Listening';
                this.updateCallUI('Höre zu …', false, 'listening');
            }
        }
    }

    enqueuePcm24k(base64) {
        try {
            const ctx = this.outputAudioContext;
            if (!ctx) return;
            if (ctx.state === 'suspended') ctx.resume();

            const binaryString = window.atob(base64);
            const buffer = new ArrayBuffer(binaryString.length);
            const view = new DataView(buffer);
            for (let i = 0; i < binaryString.length; i++) view.setUint8(i, binaryString.charCodeAt(i));

            const float32Array = new Float32Array(binaryString.length / 2);
            for (let i = 0; i < float32Array.length; i++) {
                float32Array[i] = view.getInt16(i * 2, true) / 32768.0;
            }

            const audioBuffer = ctx.createBuffer(1, float32Array.length, this.OUTPUT_SAMPLE_RATE);
            audioBuffer.getChannelData(0).set(float32Array);

            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(this.outAnalyser || ctx.destination);

            if (this.nextPlaybackTime < ctx.currentTime) {
                this.nextPlaybackTime = ctx.currentTime + 0.015;
            }
            source.start(this.nextPlaybackTime);
            this.nextPlaybackTime += audioBuffer.duration;
            this.activeSources.add(source);

            source.onended = () => {
                this.activeSources.delete(source);
                if (this.outputAudioContext && this.outputAudioContext.currentTime >= this.nextPlaybackTime - 0.08 && this.activeSources.size === 0) {
                    this.currentStatus = 'Listening';
                    this.updateCallUI('Höre zu …', false, 'listening');
                }
            };
        } catch (_) {}
    }

    processAudioInput(pcmBuffer) {
        if (!this.isSessionActive || !this.websocket || this.websocket.readyState !== WebSocket.OPEN || !this.setupCompleteReceived) return;
        const base64Audio = this.uint8ArrayToBase64(new Uint8Array(pcmBuffer));
        try {
            if (this.transportMode === 'direct') {
                this.websocket.send(JSON.stringify({
                    realtimeInput: {
                        mediaChunks: [{
                            mimeType: 'audio/pcm;rate=16000',
                            data: base64Audio
                        }]
                    }
                }));
            } else {
                this.websocket.send(JSON.stringify({
                    type: 'audio',
                    mimeType: 'audio/pcm;rate=16000',
                    data: base64Audio
                }));
            }
        } catch (_) {}
    }

    visualizeUserAudio() {
        if (!this.isSessionActive) return;
        requestAnimationFrame(() => this.visualizeUserAudio());

        if (!this.analyser || !this.dataArray || !this.setupCompleteReceived) return;

        this.analyser.getByteFrequencyData(this.dataArray);
        let sum = 0;
        for (let i = 0; i < this.dataArray.length; i++) sum += this.dataArray[i];
        const average = sum / this.dataArray.length;

        const lvl = Math.min(1, average / 60);
        this.userLevel = lvl;
        let out = 0;
        if (this.outAnalyser && this.outData) {
            this.outAnalyser.getByteFrequencyData(this.outData);
            let o = 0;
            for (let i = 0; i < this.outData.length; i++) o += this.outData[i];
            out = Math.min(1, (o / this.outData.length) / 70);
        }

        if (this.currentStatus === 'Speaking') {
            this.waves?.set(out, 'ai');
        } else if (average > 16 && this.currentStatus === 'Listening') {
            this.waves?.set(lvl, 'user');
            this.updateCallUI('Du sprichst …', false, 'user');
            this.lastSpeakTime = Date.now();
        } else if (this.currentStatus === 'Listening') {
            this.waves?.set(0.05, 'idle');
            if (this.lastSpeakTime && (Date.now() - this.lastSpeakTime > 900) && (Date.now() - this.lastSpeakTime < 4500)) {
                this.updateCallUI('Coden bereitet Antwort vor …', false, 'working');
            } else if (!this.lastSpeakTime || (Date.now() - this.lastSpeakTime >= 4500)) {
                this.updateCallUI('Höre zu …', false, 'listening');
            }
        } else {
            this.waves?.set(0.05, 'idle');
        }
    }

    uint8ArrayToBase64(u8Array) {
        let binary = '';
        const len = u8Array.byteLength;
        for (let i = 0; i < len; i++) binary += String.fromCharCode(u8Array[i]);
        return window.btoa(binary);
    }

    updateCallUI(text, isAiSpeaking = false, phase = 'idle') {
        const statusText = document.getElementById('call-status-text');
        if (statusText && !this.opts.headless && statusText.textContent !== text) {
            statusText.textContent = text;
        }
        if (isAiSpeaking) this.waves?.set(0.4, 'ai');
        try { this.opts.onStatus?.(text, phase); } catch (_) {}
    }

    handleClose(event, liveCallBtn, liveStatusIndicator) {
        if (event.code !== 1000 && event.code !== 1005) {
            const reason = event.reason || 'Verbindung getrennt.';
            this.updateCallUI(`Verbindung beendet: ${reason}`, false, 'error');
            setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 2500);
        } else {
            this.stopSession(liveCallBtn, liveStatusIndicator);
        }
    }

    handleError(event, liveCallBtn, liveStatusIndicator) {
        this.updateCallUI('Live-Verbindung nicht erreichbar.', false, 'error');
        setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 2800);
    }

    _releaseAudio() {
        this.stopAudioPlayback();
        if (this.mediaStream) this.mediaStream.getTracks().forEach(track => track.stop());
        if (this.audioProcessor) { try { this.audioProcessor.disconnect(); } catch (_) {} }
        if (this.analyser) { try { this.analyser.disconnect(); } catch (_) {} }
        if (this.inputAudioContext) { try { this.inputAudioContext.close(); } catch (_) {} }
        if (this.outputAudioContext) { try { this.outputAudioContext.close(); } catch (_) {} }
        this.inputAudioContext = null;
        this.outputAudioContext = null;
        this.mediaStream = null;
        this.audioProcessor = null;
        this.analyser = null;
        this.outAnalyser = null;
        this.outData = null;
    }

    stopSession(liveCallBtn, liveStatusIndicator) {
        this._clearConnectTimer();
        const callModal0 = document.getElementById('live-call-modal');
        const wasHeadless = !!this.opts.headless;
        if (!this.isSessionActive) {
            this.waves?.stop();
            this.waves = null;
            if (callModal0 && !wasHeadless) setTimeout(() => callModal0.classList.add('hidden'), 300);
            try { this.opts.onEnd?.(); } catch (_) {}
            this.opts = {};
            return;
        }
        this.updateCallUI('Beendet', false, 'idle');
        const ideas = this.ideas.slice();
        this.waves?.stop();
        this.waves = null;

        if (ideas.length && !this.opts.system) {
            document.dispatchEvent(new CustomEvent('liveBrainstormDone', { detail: ideas }));
        }
        try { this.opts.onEnd?.(ideas); } catch (_) {}

        this._releaseAudio();
        if (this.websocket) { try { this.websocket.close(1000, 'User ended'); } catch (_) {} }
        this.websocket = null;
        this.isSessionActive = false;
        this.setupCompleteReceived = false;
        this.currentStatus = 'Disconnected';
        this.nextPlaybackTime = 0;
        this.currentScreenText = '';

        if (callModal0 && !wasHeadless) {
            setTimeout(() => {
                callModal0.classList.add('hidden');
                callModal0.classList.remove('compact', 'study');
            }, 350);
        }
        this.opts = {};
    }
}

// Gemeinsame Gemini Live-Instanz für Chat, Lern-Studio und Live-Lernen Tafel
export const sharedLive = new MultimodalLivePrototype();
