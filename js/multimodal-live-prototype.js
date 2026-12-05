// js/multimodal-live-prototype.js – Gemini 4 Live Client über serverseitige WebSocket-Brücke (/ws/live)
// Nutzt getrennte 16kHz-Input- und 24kHz-Output-AudioContexts, Barge-In-Unterbrechung,
// Live-Transkription, Canvas-Frames (video) und Whiteboard-Werkzeugaufrufe.
import { Storage } from './storage.js';
import { auth } from './auth.js';
import { LiveWaves } from './live-waves.js';

export class MultimodalLivePrototype {
    constructor() {
        this.websocket = null;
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
        this.opts = {}; // { mode, headless, system, greeting, voice, boardTitle, compact, onReady, onEnd, onToolCall, onTranscript, onStatus }
    }

    // Bild an Gemini 4 Live schicken (Canvas/Tafel/Heftseite) via `video`-Feld
    sendImage(dataUrl) {
        if (!this.isSessionActive || !this.setupCompleteReceived || !this.websocket || this.websocket.readyState !== 1) return false;
        const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
        if (!m) return false;
        try {
            this.websocket.send(JSON.stringify({
                type: 'video',
                mimeType: m[1],
                data: m[2]
            }));
            return true;
        } catch (_) {
            return false;
        }
    }

    // Kontext-Hinweis senden (optional ohne sofortige Antwort)
    sendNote(text, turnComplete = false) {
        if (!this.isSessionActive || !this.setupCompleteReceived || !this.websocket || this.websocket.readyState !== 1) return false;
        try {
            this.websocket.send(JSON.stringify({
                type: 'clientContent',
                turns: [{ role: 'user', parts: [{ text: String(text).slice(0, 4000) }] }],
                turnComplete: !!turnComplete
            }));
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

    async initSession(liveCallBtn, liveStatusIndicator, chatHistory = [], opts = {}) {
        if (this.isSessionActive) return;
        this.opts = opts || {};

        this.chatHistory = chatHistory;
        this.currentScreenText = '';
        this.isNewAITurn = true;
        this.ideas = [];
        this.userLevel = 0;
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

        this.updateCallUI('Verbinde mit Gemini 4 Live …', false, 'connecting');

        let authToken = '';
        try {
            if (auth?.currentUser) {
                authToken = await auth.currentUser.getIdToken();
            }
        } catch (_) {}

        if (!authToken) {
            this.updateCallUI('Bitte melde dich an, um Live zu starten.', false, 'error');
            setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 2500);
            return;
        }

        const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const endpoint = `${wsProto}//${location.host}/ws/live`;

        try {
            this.websocket = new WebSocket(endpoint);
            this.websocket.onopen = (e) => this.handleOpen(e, authToken, liveCallBtn, liveStatusIndicator);
            this.websocket.onmessage = (e) => this.handleMessage(e, liveCallBtn, liveStatusIndicator);
            this.websocket.onerror = (e) => this.handleError(e, liveCallBtn, liveStatusIndicator);
            this.websocket.onclose = (e) => this.handleClose(e, liveCallBtn, liveStatusIndicator);
        } catch (error) {
            this.handleError(error, liveCallBtn, liveStatusIndicator);
        }
    }

    async handleOpen(event, authToken, liveCallBtn, liveStatusIndicator) {
        this.isSessionActive = true;
        this.currentStatus = 'Handshake';
        this.setupCompleteReceived = false;
        this.lastSpeakTime = null;
        this.nextPlaybackTime = 0;

        this.updateCallUI('Starte Gemini 4 Live …', false, 'connecting');

        const settings = Storage.getSettings() || {};
        const userName = settings.userName || 'Gast';
        const voiceSelect = document.getElementById('live-voice-selector');
        const selectedVoice = this.opts.voice || (voiceSelect ? voiceSelect.value : 'Aoede');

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

        const systemPrompt = this.opts.system
            ? this.opts.system + historyString
            : `Du bist "Coden", eine kluge, ruhige und empathische KI (wie ein echtes zweites Hirn).
Sprich den Nutzer "${userName}" persönlich an.
WICHTIGE REGELN:
1. Du sprichst per Stimme mit Gemini 4 Live. Antworte in kurzen, natürlichen, lebendigen Sätzen auf Deutsch.
2. Erkläre Konzepte anschaulich und stelle hilfreiche Rückfragen.
3. Wenn eine gute Idee entsteht oder etwas festgehalten werden soll, rufe idee_festhalten mit einem kurzen Satz auf (max. 15 Wörter).${historyString}`;

        try {
            this.websocket.send(JSON.stringify({
                type: 'init',
                authToken,
                voice: selectedVoice,
                mode: this.opts.mode || 'chat',
                systemInstruction: systemPrompt
            }));
        } catch (_) {}

        // Mikrofon (16kHz) + Output (24kHz) vorbereiten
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
            // Nicht an destination anschließen, damit kein lokales Echo entsteht!

            this.visualizeUserAudio();
        } catch (error) {
            this.updateCallUI('Mikrofon blockiert – bitte Mikrofon erlauben.', false, 'error');
            setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 3500);
        }
    }

    async handleMessage(event, liveCallBtn, liveStatusIndicator) {
        let envelope;
        try {
            let rawData = event.data;
            if (rawData instanceof Blob) rawData = await rawData.text();
            envelope = JSON.parse(rawData);
        } catch (_) {
            return;
        }

        if (envelope.type === 'error') {
            this.updateCallUI(envelope.error || 'Live-Verbindung fehlgeschlagen.', false, 'error');
            setTimeout(() => this.stopSession(liveCallBtn, liveStatusIndicator), 3800);
            return;
        }

        if (envelope.type === 'closed') {
            this.stopSession(liveCallBtn, liveStatusIndicator);
            return;
        }

        if (envelope.type === 'setupComplete') {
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

        // Werkzeugaufrufe (Whiteboard: tafel_schreiben, tafel_markieren, seite_lesen, idee_festhalten)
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
                this.websocket.send(JSON.stringify({ type: 'toolResponse', functionResponses: responses }));
            } catch (_) {}
            return;
        }

        // Audio- und Text-Teile von Gemini 4 Live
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
            this.websocket.send(JSON.stringify({
                type: 'audio',
                mimeType: 'audio/pcm;rate=16000',
                data: base64Audio
            }));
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

    stopSession(liveCallBtn, liveStatusIndicator) {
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
        this.stopAudioPlayback();
        const ideas = this.ideas.slice();
        this.waves?.stop();
        this.waves = null;
        this.outAnalyser = null;
        this.outData = null;

        if (ideas.length && !this.opts.system) {
            document.dispatchEvent(new CustomEvent('liveBrainstormDone', { detail: ideas }));
        }
        try { this.opts.onEnd?.(ideas); } catch (_) {}

        if (this.mediaStream) this.mediaStream.getTracks().forEach(track => track.stop());
        if (this.audioProcessor) { try { this.audioProcessor.disconnect(); } catch (_) {} }
        if (this.analyser) { try { this.analyser.disconnect(); } catch (_) {} }
        if (this.inputAudioContext) { try { this.inputAudioContext.close(); } catch (_) {} }
        if (this.outputAudioContext) { try { this.outputAudioContext.close(); } catch (_) {} }
        if (this.websocket) { try { this.websocket.close(1000, 'User ended'); } catch (_) {} }

        this.websocket = null;
        this.inputAudioContext = null;
        this.outputAudioContext = null;
        this.mediaStream = null;
        this.audioProcessor = null;
        this.analyser = null;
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

// Gemeinsame Gemini 4 Live-Instanz für Chat, Lern-Studio und Live-Lernen Tafel
export const sharedLive = new MultimodalLivePrototype();
