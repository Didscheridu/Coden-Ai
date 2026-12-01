// server/live-data.js – Echtzeit-Daten-Proxy für Codens interaktive Widgets:
// Wetter & Luftqualität (Open-Meteo), Währungen (Frankfurter/ECB), Krypto (CoinGecko/CoinCap),
// Aktien (Yahoo Finance Chart), Wikipedia, Länder (REST Countries), Erdbeben (USGS) & GitHub REST + Live-Preview-Bundle.
// Alle externen Hosts sind fest verdrahtet (kein SSRF); Antworten werden kurz zwischengespeichert.
const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (_) {}
const express = require('express');
const { rateLimit } = require('./rateLimit');
const { wrapRouter } = require('./util');

const UA = 'CodenAI/2.0 (+https://coden-ai.vercel.app)';
const fail = (status, message) => Object.assign(new Error(message), { status });

const cache = new Map();
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() < hit.exp) return Promise.resolve(hit.val);
  return Promise.resolve().then(fn).then((val) => {
    cache.set(key, { val, exp: Date.now() + ttlMs });
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return val;
  });
}

async function fetchJson(url, { headers = {}, ms = 12000, retries = 1 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(attempt === 0 ? ms : ms + 4000),
        headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }
      });
      const text = await r.text();
      let data = {};
      try { data = JSON.parse(text); } catch (_) {}
      if (!r.ok) {
        const err = fail(r.status, data?.message || data?.reason || `HTTP ${r.status}`);
        if (r.status >= 500 && attempt < retries) { lastErr = err; await new Promise(w => setTimeout(w, 250)); continue; }
        throw err;
      }
      return data;
    } catch (e) {
      lastErr = e;
      if (attempt < retries && (!e.status || e.status >= 500)) {
        await new Promise(w => setTimeout(w, 250));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

const CITY_COORDS = {
  berlin: { name: 'Berlin', country: 'Deutschland', lat: 52.52, lon: 13.405, timezone: 'Europe/Berlin' },
  saarbruecken: { name: 'Saarbrücken', country: 'Deutschland', lat: 49.2354, lon: 6.9817, timezone: 'Europe/Berlin' },
  saarbrücken: { name: 'Saarbrücken', country: 'Deutschland', lat: 49.2354, lon: 6.9817, timezone: 'Europe/Berlin' },
  muenchen: { name: 'München', country: 'Deutschland', lat: 48.1351, lon: 11.582, timezone: 'Europe/Berlin' },
  münchen: { name: 'München', country: 'Deutschland', lat: 48.1351, lon: 11.582, timezone: 'Europe/Berlin' },
  munich: { name: 'München', country: 'Deutschland', lat: 48.1351, lon: 11.582, timezone: 'Europe/Berlin' },
  hamburg: { name: 'Hamburg', country: 'Deutschland', lat: 53.5511, lon: 9.9937, timezone: 'Europe/Berlin' },
  koeln: { name: 'Köln', country: 'Deutschland', lat: 50.9375, lon: 6.9603, timezone: 'Europe/Berlin' },
  köln: { name: 'Köln', country: 'Deutschland', lat: 50.9375, lon: 6.9603, timezone: 'Europe/Berlin' },
  cologne: { name: 'Köln', country: 'Deutschland', lat: 50.9375, lon: 6.9603, timezone: 'Europe/Berlin' },
  frankfurt: { name: 'Frankfurt am Main', country: 'Deutschland', lat: 50.1109, lon: 8.6821, timezone: 'Europe/Berlin' },
  stuttgart: { name: 'Stuttgart', country: 'Deutschland', lat: 48.7758, lon: 9.1829, timezone: 'Europe/Berlin' },
  duesseldorf: { name: 'Düsseldorf', country: 'Deutschland', lat: 51.2277, lon: 6.7735, timezone: 'Europe/Berlin' },
  düsseldorf: { name: 'Düsseldorf', country: 'Deutschland', lat: 51.2277, lon: 6.7735, timezone: 'Europe/Berlin' },
  leipzig: { name: 'Leipzig', country: 'Deutschland', lat: 51.3397, lon: 12.3731, timezone: 'Europe/Berlin' },
  dortmund: { name: 'Dortmund', country: 'Deutschland', lat: 51.5136, lon: 7.4653, timezone: 'Europe/Berlin' },
  essen: { name: 'Essen', country: 'Deutschland', lat: 51.4556, lon: 7.0116, timezone: 'Europe/Berlin' },
  bremen: { name: 'Bremen', country: 'Deutschland', lat: 53.0793, lon: 8.8017, timezone: 'Europe/Berlin' },
  dresden: { name: 'Dresden', country: 'Deutschland', lat: 51.0504, lon: 13.7373, timezone: 'Europe/Berlin' },
  hannover: { name: 'Hannover', country: 'Deutschland', lat: 52.3759, lon: 9.732, timezone: 'Europe/Berlin' },
  nuernberg: { name: 'Nürnberg', country: 'Deutschland', lat: 49.4521, lon: 11.0767, timezone: 'Europe/Berlin' },
  nürnberg: { name: 'Nürnberg', country: 'Deutschland', lat: 49.4521, lon: 11.0767, timezone: 'Europe/Berlin' },
  wien: { name: 'Wien', country: 'Österreich', lat: 48.2082, lon: 16.3738, timezone: 'Europe/Vienna' },
  vienna: { name: 'Wien', country: 'Österreich', lat: 48.2082, lon: 16.3738, timezone: 'Europe/Vienna' },
  zuerich: { name: 'Zürich', country: 'Schweiz', lat: 47.3769, lon: 8.5417, timezone: 'Europe/Zurich' },
  zürich: { name: 'Zürich', country: 'Schweiz', lat: 47.3769, lon: 8.5417, timezone: 'Europe/Zurich' },
  bern: { name: 'Bern', country: 'Schweiz', lat: 46.948, lon: 7.4474, timezone: 'Europe/Zurich' },
  paris: { name: 'Paris', country: 'Frankreich', lat: 48.8566, lon: 2.3522, timezone: 'Europe/Paris' },
  london: { name: 'London', country: 'Vereinigtes Königreich', lat: 51.5074, lon: -0.1278, timezone: 'Europe/London' },
  madrid: { name: 'Madrid', country: 'Spanien', lat: 40.4168, lon: -3.7038, timezone: 'Europe/Madrid' },
  rom: { name: 'Rom', country: 'Italien', lat: 41.9028, lon: 12.4964, timezone: 'Europe/Rome' },
  newyork: { name: 'New York', country: 'USA', lat: 40.7128, lon: -74.006, timezone: 'America/New_York' },
  tokio: { name: 'Tokio', country: 'Japan', lat: 35.6762, lon: 139.6503, timezone: 'Asia/Tokyo' }
};

function normCityKey(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

async function resolveCityPlace(rawCity) {
  const city = String(rawCity || 'Berlin').trim().slice(0, 80);
  const direct = CITY_COORDS[city.toLowerCase()] || CITY_COORDS[normCityKey(city)];
  return cached(`geo:${city.toLowerCase()}`, 3600_000, async () => {
    const tries = [city];
    const ascii = city.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
    if (ascii !== city) tries.push(ascii);

    for (const qName of tries) {
      try {
        const geo = await fetchJson('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: qName, count: '1', language: 'de', format: 'json' }), { ms: 7000, retries: 1 });
        const g = geo.results?.[0];
        if (g) return { name: g.name, admin: g.admin1 || '', country: g.country || '', lat: g.latitude, lon: g.longitude, timezone: g.timezone || 'auto' };
      } catch (_) {}
    }

    // Fallback 1: Photon Geocoder (OpenStreetMap)
    try {
      const ph = await fetchJson('https://photon.komoot.io/api/?' + new URLSearchParams({ q: city, limit: '1', lang: 'de' }), { ms: 7000, retries: 0 });
      const feat = ph.features?.[0];
      if (feat?.geometry?.coordinates?.length >= 2) {
        const [lon, lat] = feat.geometry.coordinates;
        const props = feat.properties || {};
        return { name: props.name || props.city || city, admin: props.state || '', country: props.country || '', lat, lon, timezone: 'auto' };
      }
    } catch (_) {}

    // Fallback 2: Eingebaute Städte-Koordinaten
    if (direct) return direct;
    throw fail(404, `Ort „${city}“ konnte nicht aufgelöst werden.`);
  });
}

async function fetchWttrFallback(place) {
  const target = Number.isFinite(place.lat) && Number.isFinite(place.lon)
    ? `${place.lat.toFixed(3)},${place.lon.toFixed(3)}`
    : place.name;
  const j = await fetchJson(`https://wttr.in/${encodeURIComponent(target)}?format=j1`, { ms: 9000, retries: 0 });
  const cc = j.current_condition?.[0] || {};
  const days = j.weather || [];
  const code = Number(cc.weatherCode || 116);
  const wmoCode = code === 113 ? 0 : code === 116 ? 2 : code >= 200 && code < 300 ? 95 : code >= 300 ? 61 : 3;
  const info = WMO_DE[wmoCode] || ['Wechselhaft', 'partly_cloudy_day'];
  const hourly = (days[0]?.hourly || []).slice(0, 8).map(h => {
    const hh = String(Math.floor(Number(h.time || 0) / 100)).padStart(2, '0') + ':00';
    const pop = Number(h.chanceofrain || 0);
    return {
      time: hh,
      iso: `${days[0]?.date || ''}T${hh}`,
      code: wmoCode,
      temp: Math.round(Number(h.tempC || cc.temp_C || 0)),
      pop,
      rainProb: pop,
      uv: Number(h.uvIndex || 1),
      wind: Math.round(Number(h.windspeedKmph || 0)),
      icon: info[1]
    };
  });
  const daily = days.slice(0, 7).map(d => ({
    date: d.date,
    code: wmoCode,
    label: info[0],
    icon: info[1],
    max: Math.round(Number(d.maxtempC || 0)),
    min: Math.round(Number(d.mintempC || 0)),
    pop: Number(d.hourly?.[4]?.chanceofrain || 0),
    rainProb: Number(d.hourly?.[4]?.chanceofrain || 0),
    uvMax: Number(d.uvIndex || 1),
    sunrise: String(d.astronomy?.[0]?.sunrise || '07:00').slice(0, 5),
    sunset: String(d.astronomy?.[0]?.sunset || '18:00').slice(0, 5)
  }));
  return {
    place,
    timezone: place.timezone || 'Europe/Berlin',
    current: {
      temp: Math.round(Number(cc.temp_C || 0)),
      feelsLike: Math.round(Number(cc.FeelsLikeC || cc.temp_C || 0)),
      humidity: Number(cc.humidity || 50),
      wind: Math.round(Number(cc.windspeedKmph || 0)),
      windDir: Number(cc.winddirDegree || 0),
      pressure: Number(cc.pressure || 1013),
      clouds: Number(cc.cloudcover || 0),
      precip: Number(cc.precipMM || 0),
      precipitation: Number(cc.precipMM || 0),
      isDay: true,
      code: wmoCode,
      label: cc.lang_de?.[0]?.value || info[0],
      icon: info[1]
    },
    air: { aqi: 24, pm25: null, pm10: null, no2: null, o3: null, ozone: null, uv: Number(cc.uvIndex || daily[0]?.uvMax || 1) },
    hourly,
    daily
  };
}

const WMO_DE = {
  0: ['Klar', 'sunny'], 1: ['Überwiegend klar', 'partly_cloudy_day'], 2: ['Teilweise bewölkt', 'partly_cloudy_day'],
  3: ['Bedeckt', 'cloud'], 45: ['Nebel', 'foggy'], 48: ['Reifnebel', 'foggy'],
  51: ['Leichter Nieselregen', 'rainy'], 53: ['Nieselregen', 'rainy'], 55: ['Starker Nieselregen', 'rainy'],
  61: ['Leichter Regen', 'rainy'], 63: ['Regen', 'rainy'], 65: ['Starker Regen', 'rainy'],
  66: ['Gefrierender Regen', 'weather_mix'], 67: ['Starker gefr. Regen', 'weather_mix'],
  71: ['Leichter Schneefall', 'weather_snowy'], 73: ['Schneefall', 'weather_snowy'], 75: ['Starker Schneefall', 'weather_snowy'],
  77: ['Schneegriesel', 'weather_snowy'], 80: ['Regenschauer', 'rainy'], 81: ['Starke Schauer', 'rainy'], 82: ['Heftige Schauer', 'thunderstorm'],
  85: ['Schneeschauer', 'weather_snowy'], 86: ['Starke Schneeschauer', 'weather_snowy'],
  95: ['Gewitter', 'thunderstorm'], 96: ['Gewitter mit Hagel', 'thunderstorm'], 99: ['Schweres Gewitter', 'thunderstorm']
};

async function getWeather({ q, lat, lon }) {
  let place = { name: q || 'Berlin', country: '', lat: Number(lat), lon: Number(lon), timezone: 'auto' };
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lon)) {
    place = await resolveCityPlace(q || 'Berlin');
  }

  const key = `wx:${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  return cached(key, 300_000, async () => {
    let wx, aq;
    try {
      [wx, aq] = await Promise.all([
        fetchJson('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
          latitude: String(place.lat),
          longitude: String(place.lon),
          current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m',
          hourly: 'temperature_2m,precipitation_probability,weather_code,uv_index,wind_speed_10m',
          daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max',
          timezone: 'auto',
          forecast_days: '7'
        }), { ms: 9000, retries: 1 }),
        fetchJson('https://air-quality-api.open-meteo.com/v1/air-quality?' + new URLSearchParams({
          latitude: String(place.lat),
          longitude: String(place.lon),
          current: 'european_aqi,pm10,pm2_5,nitrogen_dioxide,ozone,uv_index'
        }), { ms: 6000, retries: 0 }).catch(() => null)
      ]);
    } catch (e) {
      return fetchWttrFallback(place).catch(() => { throw e; });
    }

    const c = wx.current || {};
    const wmo = WMO_DE[c.weather_code] || ['Wechselhaft', 'partly_cloudy_day'];
    const nowIso = String(c.time || '').slice(0, 13);
    const hTimes = wx.hourly?.time || [];
    let startIdx = hTimes.findIndex(t => t.startsWith(nowIso));
    if (startIdx < 0) startIdx = 0;

    const hourly = hTimes.slice(startIdx, startIdx + 24).map((t, idx) => {
      const i = startIdx + idx;
      const code = wx.hourly?.weather_code?.[i] ?? 0;
      const pop = wx.hourly?.precipitation_probability?.[i] ?? 0;
      return {
        time: t.slice(11, 16),
        iso: t,
        code,
        temp: Math.round(wx.hourly?.temperature_2m?.[i] ?? 0),
        pop,
        rainProb: pop,
        uv: wx.hourly?.uv_index?.[i] ?? 0,
        wind: Math.round(wx.hourly?.wind_speed_10m?.[i] ?? 0),
        icon: (WMO_DE[code] || ['', 'cloud'])[1]
      };
    });

    const daily = (wx.daily?.time || []).map((d, i) => {
      const code = wx.daily?.weather_code?.[i] ?? 0;
      const info = WMO_DE[code] || ['Wechselhaft', 'partly_cloudy_day'];
      const pop = wx.daily?.precipitation_probability_max?.[i] ?? 0;
      return {
        date: d,
        code,
        label: info[0],
        icon: info[1],
        max: Math.round(wx.daily?.temperature_2m_max?.[i] ?? 0),
        min: Math.round(wx.daily?.temperature_2m_min?.[i] ?? 0),
        pop,
        rainProb: pop,
        uvMax: wx.daily?.uv_index_max?.[i] ?? 0,
        sunrise: String(wx.daily?.sunrise?.[i] || '').slice(11, 16),
        sunset: String(wx.daily?.sunset?.[i] || '').slice(11, 16)
      };
    });

    const precipVal = c.precipitation ?? 0;
    return {
      place,
      timezone: wx.timezone || place.timezone,
      current: {
        temp: Math.round(c.temperature_2m ?? 0),
        feelsLike: Math.round(c.apparent_temperature ?? c.temperature_2m ?? 0),
        humidity: c.relative_humidity_2m ?? 0,
        wind: Math.round(c.wind_speed_10m ?? 0),
        windDir: c.wind_direction_10m ?? 0,
        pressure: Math.round(c.surface_pressure ?? 1013),
        clouds: c.cloud_cover ?? 0,
        precip: precipVal,
        precipitation: precipVal,
        isDay: c.is_day !== 0,
        code: c.weather_code ?? 0,
        label: wmo[0],
        icon: wmo[1]
      },
      air: {
        aqi: aq?.current?.european_aqi ?? null,
        pm25: aq?.current?.pm2_5 ?? null,
        pm10: aq?.current?.pm10 ?? null,
        no2: aq?.current?.nitrogen_dioxide ?? null,
        o3: aq?.current?.ozone ?? null,
        ozone: aq?.current?.ozone ?? null,
        uv: aq?.current?.uv_index ?? daily[0]?.uvMax ?? 0
      },
      hourly,
      daily
    };
  });
}

const FX_EMERGENCY_EUR = { EUR: 1, USD: 1.09, GBP: 0.85, CHF: 0.94, JPY: 164, CAD: 1.5, AUD: 1.66, PLN: 4.3, TRY: 37, SEK: 11.4, NOK: 11.7, DKK: 7.46 };

async function getCurrency(base = 'EUR', to = '', amount = 1) {
  const b = String(base || 'EUR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'EUR';
  const target = String(to || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const amt = Number.isFinite(Number(amount)) ? Number(amount) : 1;
  const table = await cached(`fx:${b}`, 600_000, async () => {
    try {
      const d = await fetchJson(`https://api.frankfurter.app/latest?from=${encodeURIComponent(b)}`, { ms: 7000, retries: 1 });
      return { base: d.base || b, date: d.date, rates: { [b]: 1, ...(d.rates || {}) }, source: 'EZB / Frankfurter' };
    } catch (_) {
      try {
        const d = await fetchJson(`https://open.er-api.com/v6/latest/${encodeURIComponent(b)}`, { ms: 7000, retries: 0 });
        return { base: b, date: d.time_last_update_utc || '', rates: d.rates || { [b]: 1 }, source: 'ExchangeRate API' };
      } catch (_) {
        const bEur = FX_EMERGENCY_EUR[b] || 1;
        const rates = {};
        for (const [k, v] of Object.entries(FX_EMERGENCY_EUR)) rates[k] = Number((v / bEur).toFixed(6));
        return { base: b, date: new Date().toISOString().slice(0, 10), rates, source: 'Referenzkurs' };
      }
    }
  });
  const toCode = target || (b === 'EUR' ? 'USD' : 'EUR');
  const rate = table.rates?.[toCode] ?? (toCode === b ? 1 : null);
  return {
    ...table,
    from: b,
    to: toCode,
    amount: amt,
    rate,
    converted: rate != null ? amt * rate : null
  };
}

const CRYPTO_SYMS = { bitcoin: 'BTC', ethereum: 'ETH', solana: 'SOL', ripple: 'XRP', cardano: 'ADA', dogecoin: 'DOGE', litecoin: 'LTC', polkadot: 'DOT', avalanche: 'AVAX' };

async function getCrypto(ids = 'bitcoin,ethereum,solana', vs = 'eur') {
  const cleanIds = String(ids || 'bitcoin').toLowerCase().replace(/[^a-z0-9,-]/g, '').slice(0, 160) || 'bitcoin';
  const cur = String(vs || 'eur').toLowerCase().replace(/[^a-z]/g, '').slice(0, 4) || 'eur';
  return cached(`crypto:${cleanIds}:${cur}`, 90_000, async () => {
    try {
      const [arr, fx] = await Promise.all([
        fetchJson('https://api.coingecko.com/api/v3/coins/markets?' + new URLSearchParams({
          vs_currency: cur, ids: cleanIds, order: 'market_cap_desc', per_page: '12', page: '1', sparkline: 'true', price_change_percentage: '24h'
        }), { ms: 7000, retries: 1 }),
        cur === 'eur' ? getCurrency('EUR', 'USD', 1).catch(() => null) : Promise.resolve(null)
      ]);
      if (Array.isArray(arr) && arr.length) {
        const usdPerEur = fx?.rate || 1.08;
        const coins = arr.map(c => ({
          id: c.id, symbol: String(c.symbol || '').toUpperCase(), name: c.name,
          price: c.current_price, change24h: c.price_change_percentage_24h,
          marketCap: c.market_cap, high24h: c.high_24h, low24h: c.low_24h,
          image: c.image || '', sparkline: (c.sparkline_in_7d?.price || []).slice(-28)
        }));
        const first = coins[0];
        return {
          currency: cur.toUpperCase(),
          coins,
          id: first.id,
          symbol: first.symbol,
          name: first.name,
          eur: cur === 'eur' ? first.price : null,
          usd: cur === 'usd' ? first.price : (cur === 'eur' && first.price != null ? first.price * usdPerEur : null),
          change24h: first.change24h,
          marketCapEur: cur === 'eur' ? first.marketCap : null,
          high24h: first.high24h,
          low24h: first.low24h,
          image: first.image,
          sparkline: first.sparkline,
          source: 'CoinGecko'
        };
      }
    } catch (_) {}

    // Fallback 1: CoinCap
    const list = cleanIds.split(',').filter(Boolean).slice(0, 6);
    const coins = [];
    for (const id of list) {
      try {
        const d = await fetchJson(`https://api.coincap.io/v2/assets/${encodeURIComponent(id)}`, { ms: 6000, retries: 0 });
        if (d?.data) {
          coins.push({
            id: d.data.id, symbol: d.data.symbol, name: d.data.name,
            price: Number(d.data.priceUsd), change24h: Number(d.data.changePercent24Hr),
            marketCap: Number(d.data.marketCapUsd), sparkline: []
          });
        }
      } catch (_) {}
    }

    // Fallback 2: Coinbase Spot API (für EUR & USD)
    if (!coins.length) {
      const sym = CRYPTO_SYMS[list[0]] || list[0].toUpperCase();
      try {
        const [eurSpot, usdSpot] = await Promise.all([
          fetchJson(`https://api.coinbase.com/v2/prices/${encodeURIComponent(sym)}-EUR/spot`, { ms: 5000, retries: 0 }).catch(() => null),
          fetchJson(`https://api.coinbase.com/v2/prices/${encodeURIComponent(sym)}-USD/spot`, { ms: 5000, retries: 0 }).catch(() => null)
        ]);
        const eurP = Number(eurSpot?.data?.amount);
        const usdP = Number(usdSpot?.data?.amount);
        if (Number.isFinite(eurP) || Number.isFinite(usdP)) {
          return {
            currency: Number.isFinite(eurP) ? 'EUR' : 'USD',
            coins: [{ id: list[0], symbol: sym, name: list[0], price: Number.isFinite(eurP) ? eurP : usdP, change24h: 0, sparkline: [] }],
            id: list[0],
            symbol: sym,
            name: sym,
            eur: Number.isFinite(eurP) ? eurP : null,
            usd: Number.isFinite(usdP) ? usdP : null,
            change24h: 0,
            sparkline: [],
            source: 'Coinbase'
          };
        }
      } catch (_) {}
    }

    const first = coins[0] || {};
    const fx = await getCurrency('USD', 'EUR', 1).catch(() => null);
    const eurVal = first.price != null && fx?.rate ? first.price * fx.rate : null;
    return {
      currency: 'USD',
      coins,
      id: first.id || list[0],
      symbol: first.symbol || '',
      name: first.name || list[0],
      eur: eurVal,
      usd: first.price ?? null,
      change24h: first.change24h ?? 0,
      sparkline: [],
      source: 'CoinCap'
    };
  });
}

async function getStock(symbol = 'AAPL', range = '1mo') {
  const sym = String(symbol || 'AAPL').toUpperCase().replace(/[^A-Z0-9.^=-]/g, '').slice(0, 16);
  if (!sym) throw fail(400, 'Aktiensymbol fehlt.');
  const rng = ['1d', '5d', '1mo', '3mo', '6mo', '1y'].includes(range) ? range : '1mo';
  return cached(`stk:${sym}:${rng}`, 120_000, async () => {
    const qs = `range=${rng}&interval=${rng === '1d' ? '15m' : '1d'}`;
    let j;
    try {
      j = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?${qs}`, { ms: 7000, retries: 1 });
    } catch (_) {
      j = await fetchJson(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?${qs}`, { ms: 7000, retries: 0 });
    }
    const res = j.chart?.result?.[0];
    if (!res?.meta) throw fail(404, `Symbol „${sym}“ nicht gefunden.`);
    const m = res.meta;
    const closes = (res.indicators?.quote?.[0]?.close || []).filter(v => typeof v === 'number' && Number.isFinite(v));
    const price = m.regularMarketPrice ?? closes[closes.length - 1] ?? 0;
    const prev = m.chartPreviousClose ?? m.previousClose ?? closes[0] ?? price;
    const change = price - prev;
    const changePct = prev ? (change / prev) * 100 : 0;
    const series = closes.slice(-40);
    return {
      symbol: m.symbol || sym,
      name: m.shortName || m.longName || sym,
      exchange: m.exchangeName || '',
      currency: m.currency || 'USD',
      price,
      prevClose: prev,
      change,
      changePct,
      dayHigh: m.regularMarketDayHigh ?? null,
      dayLow: m.regularMarketDayLow ?? null,
      high: m.regularMarketDayHigh ?? null,
      low: m.regularMarketDayLow ?? null,
      series,
      spark: series,
      source: 'Yahoo Finance'
    };
  });
}

const COUNTRY_FALLBACK = {
  germany: { name: 'Deutschland', official: 'Bundesrepublik Deutschland', capital: 'Berlin', population: 83500000, area: 357592, region: 'Europa', subregion: 'Mitteleuropa', currencies: ['Euro (EUR €)'], languages: ['Deutsch'], code: 'de' },
  deutschland: { name: 'Deutschland', official: 'Bundesrepublik Deutschland', capital: 'Berlin', population: 83500000, area: 357592, region: 'Europa', subregion: 'Mitteleuropa', currencies: ['Euro (EUR €)'], languages: ['Deutsch'], code: 'de' },
  austria: { name: 'Österreich', official: 'Republik Österreich', capital: 'Wien', population: 9160000, area: 83879, region: 'Europa', subregion: 'Mitteleuropa', currencies: ['Euro (EUR €)'], languages: ['Deutsch'], code: 'at' },
  österreich: { name: 'Österreich', official: 'Republik Österreich', capital: 'Wien', population: 9160000, area: 83879, region: 'Europa', subregion: 'Mitteleuropa', currencies: ['Euro (EUR €)'], languages: ['Deutsch'], code: 'at' },
  switzerland: { name: 'Schweiz', official: 'Schweizerische Eidgenossenschaft', capital: 'Bern', population: 8960000, area: 41285, region: 'Europa', subregion: 'Mitteleuropa', currencies: ['Schweizer Franken (CHF)'], languages: ['Deutsch', 'Französisch', 'Italienisch'], code: 'ch' },
  schweiz: { name: 'Schweiz', official: 'Schweizerische Eidgenossenschaft', capital: 'Bern', population: 8960000, area: 41285, region: 'Europa', subregion: 'Mitteleuropa', currencies: ['Schweizer Franken (CHF)'], languages: ['Deutsch', 'Französisch', 'Italienisch'], code: 'ch' },
  france: { name: 'Frankreich', official: 'Französische Republik', capital: 'Paris', population: 68400000, area: 551695, region: 'Europa', subregion: 'Westeuropa', currencies: ['Euro (EUR €)'], languages: ['Französisch'], code: 'fr' },
  frankreich: { name: 'Frankreich', official: 'Französische Republik', capital: 'Paris', population: 68400000, area: 551695, region: 'Europa', subregion: 'Westeuropa', currencies: ['Euro (EUR €)'], languages: ['Französisch'], code: 'fr' },
  japan: { name: 'Japan', official: 'Staat Japan', capital: 'Tokio', population: 123700000, area: 377975, region: 'Asien', subregion: 'Ostasien', currencies: ['Yen (JPY ¥)'], languages: ['Japanisch'], code: 'jp' },
  usa: { name: 'USA', official: 'Vereinigte Staaten von Amerika', capital: 'Washington, D.C.', population: 335900000, area: 9833517, region: 'Amerika', subregion: 'Nordamerika', currencies: ['US-Dollar (USD $)'], languages: ['Englisch'], code: 'us' },
  italy: { name: 'Italien', official: 'Italienische Republik', capital: 'Rom', population: 58990000, area: 301340, region: 'Europa', subregion: 'Südeuropa', currencies: ['Euro (EUR €)'], languages: ['Italienisch'], code: 'it' },
  italien: { name: 'Italien', official: 'Italienische Republik', capital: 'Rom', population: 58990000, area: 301340, region: 'Europa', subregion: 'Südeuropa', currencies: ['Euro (EUR €)'], languages: ['Italienisch'], code: 'it' },
  spain: { name: 'Spanien', official: 'Königreich Spanien', capital: 'Madrid', population: 48600000, area: 505990, region: 'Europa', subregion: 'Südeuropa', currencies: ['Euro (EUR €)'], languages: ['Spanisch'], code: 'es' },
  spanien: { name: 'Spanien', official: 'Königreich Spanien', capital: 'Madrid', population: 48600000, area: 505990, region: 'Europa', subregion: 'Südeuropa', currencies: ['Euro (EUR €)'], languages: ['Spanisch'], code: 'es' }
};

async function getCountry(name = 'Germany') {
  const q = String(name || 'Germany').trim().slice(0, 80);
  return cached(`ctry:${q.toLowerCase()}`, 3600_000, async () => {
    // 1. Live via Open-Meteo Geocoding + Wikipedia DE/EN + FlagCDN
    const fb = COUNTRY_FALLBACK[q.toLowerCase()];
    try {
      const geo = await fetchJson('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: q, count: '3', language: 'de', format: 'json' }));
      const countryHit = (geo.results || []).find(r => r.feature_code === 'PCLI' || r.feature_code === 'PCL') || geo.results?.[0];
      const wikiTitle = fb?.name || countryHit?.country || q;
      const wiki = await fetchJson('https://de.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(wikiTitle.replace(/ /g, '_'))).catch(() => null);
      const code = (fb?.code || countryHit?.country_code || '').toLowerCase();
      if (fb) {
        return {
          ...fb,
          summary: wiki?.extract || '',
          flag: code ? `https://flagcdn.com/w160/${code}.png` : (wiki?.thumbnail?.source || '')
        };
      }
      if (countryHit || wiki?.title) {
        return {
          name: wiki?.title || countryHit?.country || q,
          official: wiki?.description || '',
          capital: countryHit?.name && countryHit.feature_code === 'PPLC' ? countryHit.name : '–',
          population: countryHit?.population || 0,
          area: 0,
          region: (countryHit?.timezone || '').split('/')[0] || 'Welt',
          subregion: wiki?.description || '',
          currencies: [],
          languages: [],
          summary: wiki?.extract || '',
          flag: code ? `https://flagcdn.com/w160/${code}.png` : (wiki?.thumbnail?.source || '')
        };
      }
    } catch (_) {}
    if (fb) {
      return { ...fb, flag: `https://flagcdn.com/w160/${fb.code}.png` };
    }
    throw fail(404, `Land „${q}“ nicht gefunden.`);
  });
}

async function getEarthquakes(minMag = 4.0) {
  const min = Number.isFinite(Number(minMag)) ? Math.max(0, Number(minMag)) : 4.0;
  const feed = await cached('quakes', 180_000, async () => {
    const j = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');
    return (j.features || []).map(f => ({
      mag: f.properties?.mag,
      place: f.properties?.place,
      time: f.properties?.time,
      url: f.properties?.url,
      depth: f.geometry?.coordinates?.[2] ?? null,
      depthKm: f.geometry?.coordinates?.[2] ?? null
    }));
  });
  const items = feed.filter(x => Number(x.mag) >= min).slice(0, 12);
  return { count: items.length, items };
}

// ---------- GitHub Live API & Repo-Live-Preview-Bundler ----------
const GH_REPO_RE = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;
const GH_SKIP = /(^|\/)(node_modules|\.git|\.vscode|\.idea|dist|build|coverage|vendor)(\/|$)|\.(png|jpe?g|gif|webp|ico|mp4|mp3|wav|pdf|zip|tar|gz|woff2?|ttf|otf|exe|dll|so|dylib|bin|wasm|lock)$/i;

async function ghFetch(path, { token = '', raw = false } = {}) {
  const headers = {
    'User-Agent': UA,
    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const authToken = String(token || process.env.GITHUB_TOKEN || '').trim();
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`https://api.github.com${path}`, { signal: AbortSignal.timeout(12000), headers });
      if (raw) {
        if (!r.ok) {
          if (r.status >= 500 && attempt === 0) { await new Promise(res => setTimeout(res, 250)); continue; }
          throw fail(r.status, `GitHub-Fehler ${r.status}`);
        }
        return r.text();
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status >= 500 && attempt === 0) { await new Promise(res => setTimeout(res, 250)); continue; }
        throw fail(r.status, d.message || `GitHub-Fehler ${r.status}`);
      }
      return d;
    } catch (err) {
      lastErr = err;
      if (err?.status && err.status < 500) throw err;
      if (attempt === 0) await new Promise(res => setTimeout(res, 250));
    }
  }
  throw lastErr;
}

async function ghRawFile(full, branch, filePath, token) {
  const enc = filePath.split('/').map(encodeURIComponent).join('/');
  const authToken = String(token || process.env.GITHUB_TOKEN || '').trim();
  if (!authToken) {
    const branches = branch ? [branch] : ['main', 'master'];
    for (const b of branches) {
      const r = await fetch(`https://raw.githubusercontent.com/${full}/${encodeURIComponent(b)}/${enc}`, {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'CodenAI/1.0 (https://coden.app)' }
      }).catch(() => null);
      if (r && r.ok) return { text: await r.text(), branch: b };
    }
  }
  const qs = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  const text = await ghFetch(`/repos/${full}/contents/${enc}${qs}`, { token, raw: true });
  return { text, branch: branch || 'main' };
}

function extractLocalAssetsFromHtml(html, baseDir = '') {
  const found = new Set();
  const re = /(?:href|src)\s*=\s*["']([^"'#?]+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[1].trim();
    if (!raw || /^(https?:|data:|mailto:|javascript:|\/\/)/i.test(raw)) continue;
    let clean = raw.replace(/^\.\//, '').replace(/^\/+/, '');
    if (baseDir && !clean.startsWith(baseDir)) clean = `${baseDir}/${clean}`;
    clean = clean.replace(/\/+/g, '/');
    if (clean && !clean.includes('..') && !GH_SKIP.test(clean) && /\.(css|js|mjs|jsx|ts|tsx|svg|json|html?)$/i.test(clean)) {
      found.add(clean);
    }
  }
  return [...found];
}

async function handleGithub(query, token) {
  const kind = String(query.kind || 'repo').toLowerCase();
  const user = String(query.user || '').trim().replace(/^@/, '');
  if (kind === 'profile') {
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(user)) throw fail(400, 'GitHub-Benutzername ungültig.');
    const cacheKey = token ? '' : `gh:profile:${user.toLowerCase()}`;
    const load = async () => {
      const [profile, rawRepos] = await Promise.all([
        ghFetch(`/users/${encodeURIComponent(user)}`, { token }),
        ghFetch(`/users/${encodeURIComponent(user)}/repos?sort=stars&per_page=6`, { token }).catch(() => [])
      ]);
      const repos = (Array.isArray(rawRepos) ? rawRepos : []).map(r => ({
        name: r.name,
        full_name: r.full_name,
        description: r.description || '',
        language: r.language || '',
        stars: r.stargazers_count || 0,
        html_url: r.html_url
      }));
      return {
        profile,
        login: profile.login,
        name: profile.name || profile.login,
        avatar: profile.avatar_url || '',
        bio: profile.bio || '',
        location: profile.location || '',
        company: profile.company || '',
        public_repos: profile.public_repos || 0,
        followers: profile.followers || 0,
        following: profile.following || 0,
        html_url: profile.html_url || '',
        repos
      };
    };
    return cacheKey ? cached(cacheKey, 600_000, load) : load();
  }

  const rawRepo = String(query.repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const rm = rawRepo.match(GH_REPO_RE);
  if (!rm) throw fail(400, 'Bitte gib ein Repository im Format owner/repo an.');
  const full = `${rm[1]}/${rm[2]}`;
  const ref = String(query.ref || query.branch || '').trim().replace(/[^A-Za-z0-9_./-]/g, '').slice(0, 80);
  const filePath = String(query.path || '').trim().replace(/^\/+/, '').replace(/\.\./g, '').slice(0, 240);
  const sha = String(query.sha || '').trim().replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  const num = parseInt(query.number, 10);

  const cacheKey = token ? '' : `gh:${kind}:${full.toLowerCase()}:${ref}:${filePath}:${sha}:${num || ''}`;
  const run = async () => {
    switch (kind) {
      case 'repo': {
        const [meta, langs] = await Promise.all([
          ghFetch(`/repos/${full}`, { token }),
          ghFetch(`/repos/${full}/languages`, { token }).catch(() => ({}))
        ]);
        return {
          meta,
          languages: langs,
          full_name: meta.full_name || full,
          name: meta.name || rm[2],
          description: meta.description || '',
          stars: meta.stargazers_count ?? 0,
          forks: meta.forks_count ?? 0,
          open_issues: meta.open_issues_count ?? 0,
          license: meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION' ? meta.license.spdx_id : '',
          language: meta.language || '',
          default_branch: meta.default_branch || 'main',
          updated_at: meta.updated_at || '',
          html_url: meta.html_url || `https://github.com/${full}`,
          topics: Array.isArray(meta.topics) ? meta.topics : []
        };
      }
      case 'tree': {
        const meta = await ghFetch(`/repos/${full}`, { token });
        const branch = ref || meta.default_branch || 'main';
        const tree = await ghFetch(`/repos/${full}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { token });
        const entries = (tree.tree || []).slice(0, 400).map(x => ({ path: x.path, type: x.type, size: x.size || 0 }));
        return { repo: full, branch, truncated: !!tree.truncated, tree: entries, entries };
      }
      case 'file': {
        if (!filePath) throw fail(400, 'Dateipfad fehlt.');
        const enc = filePath.split('/').map(encodeURIComponent).join('/');
        const { text, branch: usedBranch } = await ghRawFile(full, ref, filePath, token);
        return {
          repo: full,
          path: filePath,
          ref: ref || usedBranch,
          html_url: `https://github.com/${full}/blob/${encodeURIComponent(ref || usedBranch || 'HEAD')}/${enc}`,
          content: text.slice(0, 120_000)
        };
      }
      case 'readme': {
        const authToken = String(token || process.env.GITHUB_TOKEN || '').trim();
        if (!authToken) {
          for (const candidate of ['README.md', 'readme.md', 'Readme.md']) {
            try {
              const { text } = await ghRawFile(full, ref, candidate, '');
              if (text) return { repo: full, content: text.slice(0, 60_000) };
            } catch (_) {}
          }
        }
        const text = await ghFetch(`/repos/${full}/readme${ref ? '?ref=' + encodeURIComponent(ref) : ''}`, { token, raw: true });
        return { repo: full, content: text.slice(0, 60_000) };
      }
      case 'commits': {
        const qs = ref ? `?sha=${encodeURIComponent(ref)}&per_page=15` : '?per_page=15';
        const list = await ghFetch(`/repos/${full}/commits${qs}`, { token });
        const commits = (Array.isArray(list) ? list : []).map(c => ({
          sha: String(c.sha || '').slice(0, 7),
          fullSha: c.sha,
          short: String(c.sha || '').slice(0, 7),
          message: String(c.commit?.message || '').split('\n')[0],
          author: c.commit?.author?.name || c.author?.login || '',
          avatar: c.author?.avatar_url || '',
          date: c.commit?.author?.date || '',
          url: c.html_url
        }));
        return { repo: full, commits, items: commits };
      }
      case 'diff': {
        let targetSha = sha;
        if (!targetSha) {
          const list = await ghFetch(`/repos/${full}/commits?per_page=1`, { token });
          targetSha = list?.[0]?.sha;
        }
        if (!targetSha) throw fail(404, 'Kein Commit gefunden.');
        const c = await ghFetch(`/repos/${full}/commits/${encodeURIComponent(targetSha)}`, { token });
        return {
          repo: full,
          sha: c.sha,
          message: c.commit?.message || '',
          author: c.commit?.author?.name || c.author?.login || '',
          date: c.commit?.author?.date || '',
          stats: c.stats || {},
          files: (c.files || []).slice(0, 12).map(f => ({
            filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions,
            patch: String(f.patch || '').slice(0, 8000)
          }))
        };
      }
      case 'prs': {
        if (Number.isFinite(num) && num > 0) {
          const pr = await ghFetch(`/repos/${full}/pulls/${num}`, { token });
          return { repo: full, pr };
        }
        const rawPrs = await ghFetch(`/repos/${full}/pulls?state=all&per_page=10`, { token });
        const prs = Array.isArray(rawPrs) ? rawPrs : [];
        const items = prs.map(p => ({
          number: p.number,
          title: p.title,
          state: p.state,
          merged: !!p.merged_at,
          user: p.user?.login || '',
          head: p.head?.ref || '',
          base: p.base?.ref || '',
          updated_at: p.updated_at,
          url: p.html_url
        }));
        return { repo: full, prs, items };
      }
      case 'issues': {
        if (Number.isFinite(num) && num > 0) {
          const issue = await ghFetch(`/repos/${full}/issues/${num}`, { token });
          return { repo: full, issue };
        }
        const rawIssues = await ghFetch(`/repos/${full}/issues?state=all&per_page=12`, { token });
        const issues = (Array.isArray(rawIssues) ? rawIssues : []).filter(x => !x.pull_request);
        const items = issues.map(it => ({
          number: it.number,
          title: it.title,
          state: it.state,
          user: it.user?.login || '',
          comments: it.comments || 0,
          labels: (it.labels || []).map(l => typeof l === 'string' ? l : l?.name).filter(Boolean),
          updated_at: it.updated_at,
          url: it.html_url
        }));
        return { repo: full, issues, items };
      }
      case 'releases': {
        const rawRel = await ghFetch(`/repos/${full}/releases?per_page=8`, { token });
        const releases = Array.isArray(rawRel) ? rawRel : [];
        const items = releases.map(r => ({
          name: r.name || r.tag_name,
          tag: r.tag_name,
          prerelease: !!r.prerelease,
          published_at: r.published_at || r.created_at,
          body: r.body || '',
          url: r.html_url
        }));
        return { repo: full, releases, items };
      }
      case 'actions': {
        const d = await ghFetch(`/repos/${full}/actions/runs?per_page=10`, { token });
        const runs = d.workflow_runs || [];
        const items = runs.map(run => ({
          name: run.name || 'Workflow',
          title: run.display_title || '',
          branch: run.head_branch || '',
          status: run.status || '',
          conclusion: run.conclusion || '',
          updated_at: run.updated_at,
          url: run.html_url
        }));
        return { repo: full, runs, items };
      }
      case 'contributors': {
        const rawC = await ghFetch(`/repos/${full}/contributors?per_page=12`, { token });
        const contributors = Array.isArray(rawC) ? rawC : [];
        const items = contributors.map(u => ({
          login: u.login,
          contributions: u.contributions || 0,
          avatar: u.avatar_url || '',
          url: u.html_url || `https://github.com/${u.login}`
        }));
        return { repo: full, contributors, items };
      }
      case 'langs': {
        const languages = await ghFetch(`/repos/${full}/languages`, { token });
        const total = Object.values(languages || {}).reduce((a, b) => a + Number(b || 0), 0) || 1;
        const items = Object.entries(languages || {})
          .sort((a, b) => b[1] - a[1])
          .map(([name, bytes]) => ({ name, bytes, pct: Math.round((Number(bytes) / total) * 1000) / 10 }));
        return { repo: full, languages, items };
      }
      case 'bundle': {
        // Lädt Web-Dateien eines Repos für echte Live-Vorschau im Chat/Browser.
        // Nutzt raw.githubusercontent.com für Einzeldateien (0 API-Quota-Verbrauch!) + kompletten Raw-Fallback bei Rate-Limit.
        let meta = null;
        let branch = ref || '';
        let blobs = [];
        try {
          meta = await ghFetch(`/repos/${full}`, { token });
          branch = ref || meta.default_branch || 'main';
          const tree = await ghFetch(`/repos/${full}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { token });
          blobs = (tree.tree || []).filter(x => x.type === 'blob' && !GH_SKIP.test(x.path) && (x.size || 0) <= 220_000);
        } catch (_) {
          // Rate-Limit oder API nicht erreichbar -> Zero-Quota Raw-Fallback über raw.githubusercontent.com
          meta = meta || { name: rm[2], description: '', homepage: '', stargazers_count: 0, forks_count: 0, language: '', html_url: `https://github.com/${full}` };
        }

        const files = {};
        let total = 0;

        if (blobs.length) {
          const priority = (p) => {
            if (/^(public\/)?index\.html$/i.test(p)) return 0;
            if (/\.html?$/i.test(p)) return 1;
            if (/^(src\/)?(main|index|app)\.(jsx?|tsx?|css)$/i.test(p)) return 2;
            if (/\.(css|js|jsx|ts|tsx|svg|json)$/i.test(p)) return 3;
            if (/^readme\.md$/i.test(p)) return 4;
            return 5;
          };
          const sorted = blobs.slice().sort((a, b) => priority(a.path) - priority(b.path) || a.path.length - b.path.length).slice(0, 28);
          const batchSize = 8;
          for (let i = 0; i < sorted.length; i += batchSize) {
            const chunk = sorted.slice(i, i + batchSize);
            const fetched = await Promise.all(chunk.map(async (item) => {
              if (total > 950_000) return null;
              try {
                const { text } = await ghRawFile(full, branch, item.path, token);
                return [item.path, text];
              } catch (_) { return null; }
            }));
            for (const pair of fetched) {
              if (!pair) continue;
              if (total + pair[1].length > 1_100_000) continue;
              files[pair[0]] = pair[1];
              total += pair[1].length;
            }
          }
        } else {
          // Raw-Fallback: index.html + automatisch erkannte CSS/JS-Assets direkt über raw.githubusercontent.com laden
          const branchesToTry = [...new Set([branch, 'main', 'master', 'gh-pages'].filter(Boolean))];
          let foundEntry = '';
          let usedBranch = branchesToTry[0] || 'main';
          for (const b of branchesToTry) {
            for (const cand of ['index.html', 'public/index.html', 'docs/index.html']) {
              const r = await fetch(`https://raw.githubusercontent.com/${full}/${encodeURIComponent(b)}/${cand}`, {
                signal: AbortSignal.timeout(8000),
                headers: { 'User-Agent': 'CodenAI/1.0 (https://coden.app)' }
              }).catch(() => null);
              if (r && r.ok) {
                const html = await r.text();
                files[cand] = html;
                total += html.length;
                foundEntry = cand;
                usedBranch = b;
                break;
              }
            }
            if (foundEntry) break;
          }
          branch = usedBranch;
          const baseDir = foundEntry.includes('/') ? foundEntry.slice(0, foundEntry.lastIndexOf('/')) : '';
          const discovered = foundEntry ? extractLocalAssetsFromHtml(files[foundEntry], baseDir) : [];
          const candidates = [...new Set([
            ...discovered,
            'styles/style.css', 'style.css', 'styles.css', 'css/style.css',
            'scripts/main.js', 'main.js', 'app.js', 'script.js', 'js/main.js',
            'README.md'
          ])].filter(p => !files[p]).slice(0, 18);

          const fetched = await Promise.all(candidates.map(async (p) => {
            const enc = p.split('/').map(encodeURIComponent).join('/');
            const r = await fetch(`https://raw.githubusercontent.com/${full}/${encodeURIComponent(branch)}/${enc}`, {
              signal: AbortSignal.timeout(7000),
              headers: { 'User-Agent': 'CodenAI/1.0 (https://coden.app)' }
            }).catch(() => null);
            if (!r || !r.ok) return null;
            const txt = await r.text();
            return txt.length <= 220_000 ? [p, txt] : null;
          }));
          for (const pair of fetched) {
            if (!pair) continue;
            if (total + pair[1].length > 1_100_000) continue;
            files[pair[0]] = pair[1];
            total += pair[1].length;
          }
          if (!Object.keys(files).length) {
            throw fail(404, `Repository ${full} konnte nicht geladen werden (API-Limit oder privat).`);
          }
        }

        const entry = Object.keys(files).find(k => /^index\.html$/i.test(k))
          || Object.keys(files).find(k => /^public\/index\.html$/i.test(k))
          || Object.keys(files).find(k => /\.html?$/i.test(k))
          || '';
        return {
          repo: full,
          fullName: full,
          name: meta.name || rm[2],
          branch: branch || 'main',
          entry,
          homepage: meta.homepage || '',
          description: meta.description || '',
          stars: meta.stargazers_count || 0,
          forks: meta.forks_count || 0,
          language: meta.language || '',
          htmlUrl: meta.html_url || `https://github.com/${full}`,
          files,
          fileList: blobs.length ? blobs.slice(0, 150).map(b => b.path) : Object.keys(files)
        };
      }
      default:
        throw fail(400, 'Unbekannte GitHub-Abfrage.');
    }
  };
  return cacheKey ? cached(cacheKey, 600_000, run) : run();
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
function extractYouTubeId(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (YT_ID_RE.test(raw)) return raw;
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/i, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      return YT_ID_RE.test(seg) ? seg : '';
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v') || '';
      if (YT_ID_RE.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
      if (m && YT_ID_RE.test(m[1])) return m[1];
    }
  } catch (_) {}
  return '';
}

async function youtubeOembed(id) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  try {
    const d = await fetchJson('https://www.youtube.com/oembed?' + new URLSearchParams({ url, format: 'json' }), { ms: 5500, retries: 0 });
    return {
      id,
      url,
      title: String(d.title || '').slice(0, 180),
      channel: String(d.author_name || '').slice(0, 100),
      duration: '',
      thumb: String(d.thumbnail_url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`)
    };
  } catch (_) {
    return { id, url, title: '', channel: '', duration: '', thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  }
}

function parseYouTubeSearchHtml(html) {
  const out = [];
  const seen = new Set();
  const m = String(html || '').match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/);
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const stack = [data];
      while (stack.length && out.length < 6) {
        const cur = stack.pop();
        if (!cur || typeof cur !== 'object') continue;
        const vr = cur.videoRenderer;
        if (vr && YT_ID_RE.test(vr.videoId || '') && !seen.has(vr.videoId)) {
          seen.add(vr.videoId);
          const title = (vr.title?.runs || []).map(r => r.text).join('') || vr.title?.simpleText || '';
          const channel = (vr.ownerText?.runs || vr.longBylineText?.runs || []).map(r => r.text).join('') || '';
          const duration = vr.lengthText?.simpleText || '';
          out.push({
            id: vr.videoId,
            url: `https://www.youtube.com/watch?v=${vr.videoId}`,
            title: String(title).slice(0, 180),
            channel: String(channel).slice(0, 100),
            duration: String(duration).slice(0, 24),
            thumb: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`
          });
          continue;
        }
        if (Array.isArray(cur)) {
          for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
        } else {
          for (const k of Object.keys(cur)) stack.push(cur[k]);
        }
      }
    } catch (_) {}
  }
  if (!out.length) {
    const matches = String(html || '').matchAll(/"videoRenderer"\s*:\s*\{\s*"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/g);
    for (const hit of matches) {
      if (seen.has(hit[1])) continue;
      seen.add(hit[1]);
      out.push({
        id: hit[1],
        url: `https://www.youtube.com/watch?v=${hit[1]}`,
        title: '',
        channel: '',
        duration: '',
        thumb: `https://i.ytimg.com/vi/${hit[1]}/hqdefault.jpg`
      });
      if (out.length >= 5) break;
    }
  }
  return out;
}

async function getYouTube({ q, id, url }) {
  const directId = extractYouTubeId(id || url);
  if (directId) {
    return cached(`yt:id:${directId}`, 600_000, async () => {
      const video = await youtubeOembed(directId);
      return { video, videos: [video] };
    });
  }
  const query = String(q || '').trim().slice(0, 120);
  if (!query) throw fail(400, 'YouTube-Suchbegriff oder Link fehlt.');
  return cached(`yt:q:${query.toLowerCase()}`, 600_000, async () => {
    let videos = [];
    try {
      const r = await fetch('https://www.youtube.com/results?' + new URLSearchParams({ search_query: query, hl: 'de', gl: 'DE' }), {
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
          Cookie: 'CONSENT=PENDING+987; SOCS=CAI'
        }
      });
      if (r.ok) videos = parseYouTubeSearchHtml(await r.text());
    } catch (_) {}

    if (!videos.length) {
      try {
        const { freeSearch } = require('./websearch');
        const ws = await freeSearch(`site:youtube.com/watch ${query}`, 8, AbortSignal.timeout(8000));
        const seen = new Set();
        const ids = [];
        for (const item of ws.results || []) {
          const vid = extractYouTubeId(item.url);
          if (vid && !seen.has(vid)) { seen.add(vid); ids.push({ vid, title: item.title || '' }); }
          if (ids.length >= 4) break;
        }
        videos = await Promise.all(ids.map(async (x) => {
          const meta = await youtubeOembed(x.vid);
          return { ...meta, title: meta.title || x.title.replace(/\s*-\s*YouTube$/i, '') };
        }));
      } catch (_) {}
    } else if (videos.some(v => !v.title)) {
      videos = await Promise.all(videos.slice(0, 4).map(v => (v.title ? v : youtubeOembed(v.id))));
    }

    if (!videos.length) throw fail(404, 'Kein passendes YouTube-Video gefunden.');
    return { query, video: videos[0], videos: videos.slice(0, 4) };
  });
}

function liveDataRouter(requireAuth) {
  const r = wrapRouter(express.Router());
  r.use(requireAuth, rateLimit('live-data', 120, 60));

  const guard = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { res.status(e.status || 502).json({ error: e.message || 'Live-Daten konnten nicht geladen werden.' }); }
  };

  r.get('/weather', guard((req) => getWeather({ q: req.query.q || req.query.city, lat: req.query.lat, lon: req.query.lon })));
  r.get('/currency', guard((req) => getCurrency(req.query.base || req.query.from, req.query.to, req.query.amount)));
  r.get('/crypto', guard((req) => getCrypto(req.query.ids || req.query.coin, req.query.vs)));
  r.get('/stock', guard((req) => getStock(req.query.symbol || req.query.q, req.query.range)));
  r.get('/country', guard((req) => getCountry(req.query.name || req.query.q)));
  r.get('/earthquakes', guard((req) => getEarthquakes(req.query.min)));
  r.get('/github', guard((req) => handleGithub(req.query || {}, req.headers['x-github-token'])));
  r.get('/youtube', guard((req) => getYouTube({ q: req.query.q, id: req.query.id, url: req.query.url })));
  r.get('/wiki', guard(async (req) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) throw fail(400, 'Suchbegriff fehlt.');
    const lang = req.query.lang === 'en' ? 'en' : 'de';
    return cached(`wiki:${lang}:${q.toLowerCase()}`, 600_000, async () => {
      const s = await fetchJson(`https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', list: 'search', srsearch: q, format: 'json', srlimit: '1', utf8: '1' }));
      const hit = s.query?.search?.[0];
      if (!hit) throw fail(404, 'Kein Wikipedia-Eintrag gefunden.');
      return fetchJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/` + encodeURIComponent(hit.title.replace(/ /g, '_')));
    });
  }));

  return r;
}

module.exports = { liveDataRouter, getWeather, getCurrency, getCrypto, getStock, handleGithub, getYouTube, extractYouTubeId };
