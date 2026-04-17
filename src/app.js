const APP_CONFIG = {
  endpointUrl: "https://script.google.com/macros/s/AKfycbxwG_YxdP3aiW46ZejOY0h0KVcTQ_fOusFE_HQUDUNmzVn2aXDtE1FKHMvGgv8bExGK/exec",
  intervalMs: 15000,
  fetchMode: "no-cors",
  dbName: "test-red-db",
  dbVersion: 3,
  storeName: "registros",
  jsonpGetTimeoutMs: 28000
};

const state = {
  running: false,
  timerId: null,
  uiTimerId: null,
  cycleStartedAt: 0,
  chart: null,
  records: [],
  tablePage: 1,
  tablePageSize: 8,
  queueSending: false,
  cycleBusy: false,
  fieldRecords: [],
  serverRecords: [],
  tablePageServer: 1
};

const el = {
  lugarInput: document.getElementById("lugarInput"),
  etapaSelect: document.getElementById("etapaSelect"),
  campoSelect: document.getElementById("campoSelect"),
  mensajeInput: document.getElementById("mensajeInput"),
  sendNowBtn: document.getElementById("sendNowBtn"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn"),
  exportBtn: document.getElementById("exportBtn"),
  statusLine: document.getElementById("statusLine"),
  countTotal: document.getElementById("countTotal"),
  countConInternet: document.getElementById("countConInternet"),
  countSinInternet: document.getElementById("countSinInternet"),
  nextSendLabel: document.getElementById("nextSendLabel"),
  trendLabel: document.getElementById("trendLabel"),
  trendCard: document.getElementById("trendCard"),
  trendPanel: document.getElementById("trendPanel"),
  trendText: document.getElementById("trendText"),
  cycleProgressBar: document.getElementById("cycleProgressBar"),
  recordsTbody: document.getElementById("recordsTbody"),
  prevPageBtn: document.getElementById("prevPageBtn"),
  nextPageBtn: document.getElementById("nextPageBtn"),
  pageInfo: document.getElementById("pageInfo"),
  syncBanner: document.getElementById("syncBanner"),
  syncStatusText: document.getElementById("syncStatusText"),
  serverRecordsTbody: document.getElementById("serverRecordsTbody"),
  prevPageSrvBtn: document.getElementById("prevPageSrvBtn"),
  nextPageSrvBtn: document.getElementById("nextPageSrvBtn"),
  pageInfoSrv: document.getElementById("pageInfoSrv")
};

let dbInstance = null;

const emptyOption = '<option value="">No aplica</option>';
function nowIso() { return new Date().toISOString(); }
function formatDateTime(d) {
  return { date: d.toLocaleDateString("es-ES"), time: d.toLocaleTimeString("es-ES", { hour12: false }) };
}

function populateSelects() {
  const etapas = [];
  for (let i = 1; i <= 9; i += 1) etapas.push(`E${i}`);
  const campos = [];
  for (let i = 1; i <= 9; i += 1) campos.push(`C${i}`);
  el.etapaSelect.innerHTML = emptyOption + etapas.map((v) => `<option value="${v}">${v}</option>`).join("");
  el.campoSelect.innerHTML = emptyOption + campos.map((v) => `<option value="${v}">${v}</option>`).join("");
}

async function openDB() {
  if (dbInstance) return dbInstance;
  dbInstance = await new Promise((resolve, reject) => {
    const req = indexedDB.open(APP_CONFIG.dbName, APP_CONFIG.dbVersion);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(APP_CONFIG.storeName)) {
        const store = db.createObjectStore(APP_CONFIG.storeName, { keyPath: "id", autoIncrement: true });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
  return dbInstance;
}

async function dbAdd(record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APP_CONFIG.storeName, "readwrite");
    tx.objectStore(APP_CONFIG.storeName).add(record);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGetAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APP_CONFIG.storeName, "readonly");
    const req = tx.objectStore(APP_CONFIG.storeName).getAll();
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result || []);
  });
}

async function dbPut(record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APP_CONFIG.storeName, "readwrite");
    tx.objectStore(APP_CONFIG.storeName).put(record);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbClearAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APP_CONFIG.storeName, "readwrite");
    tx.objectStore(APP_CONFIG.storeName).clear();
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

function setStatusLine(text) { el.statusLine.textContent = text; }
function setSyncStatus(type, text) {
  el.syncBanner.className = `sync-banner ${type}`;
  el.syncStatusText.textContent = text;
}

function syncConnectionLabel() {
  return navigator.onLine ? "Con internet" : "Sin internet";
}

function labelInternetEnPunto(r) {
  if (r.tenia_internet === true) return "Con internet";
  if (r.tenia_internet === false) return "Sin internet";
  return "—";
}

function cellInternetClass(r) {
  if (r.tenia_internet === true) return "cell-internet con";
  if (r.tenia_internet === false) return "cell-internet sin";
  return "cell-internet unk";
}

function detalleEstadoDisplay(estado) {
  switch (estado) {
    case "LOCAL": return "Medición local";
    case "OK": return "Servidor OK";
    case "SIN RED": return "Sin red";
    case "ERROR RED": return "Error red";
    case "PENDIENTE": return "Pendiente";
    case "ERROR": return "Error";
    default: return estado || "—";
  }
}

function fuenteMedicionCorta(f) {
  if (!f) return "";
  const m = { fetch204: "ping HTTP", rtt: "RTT", offline: "offline", sin_datos: "—" };
  return m[f] ? `(${m[f]})` : `(${f})`;
}

function buildSyncBannerText(pendingCount, activityNote) {
  const n = Math.max(0, Number(pendingCount) || 0);
  const base = `${syncConnectionLabel()} · Pendientes: ${n}`;
  if (activityNote && String(activityNote).trim()) {
    return `${base} · ${String(activityNote).trim()}`;
  }
  return base;
}

function syncBannerClassForState(pendingCount, opts) {
  if (opts && opts.forceError) return "sync-error";
  if (opts && opts.forceSending) return "sync-sending";
  if (!navigator.onLine || pendingCount > 0) return "sync-pending";
  return "sync-uploaded";
}

function applySyncBannerStandard(pendingOverride) {
  if (state.queueSending) return;
  const pendingCount = pendingOverride != null ? pendingOverride : getPendingCount(state.records);
  const text = buildSyncBannerText(pendingCount, "");
  setSyncStatus(syncBannerClassForState(pendingCount, {}), text);
}

function updateSyncBannerActivity(activityNote, pendingOverride) {
  const pendingCount = pendingOverride != null ? pendingOverride : getPendingCount(state.records);
  const text = buildSyncBannerText(pendingCount, activityNote);
  setSyncStatus("sync-sending", text);
}

function getPendingCount(records) {
  return records.filter((r) => r.pendiente_envio === true).length;
}

/** Totales globales: mediciones de caminata + envíos (con/sin internet en cada punto). */
function computeStats(allRecords) {
  const con = allRecords.filter((r) => r.tenia_internet === true).length;
  const sin = allRecords.filter((r) => r.tenia_internet === false).length;
  el.countTotal.textContent = String(allRecords.length);
  el.countConInternet.textContent = String(con);
  el.countSinInternet.textContent = String(sin);
}

function updateTrend(records) {
  const sorted = [...records].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (sorted.length < 2) {
    el.trendLabel.textContent = "—";
    el.trendCard.className = "live-item trend-card-neutral";
    el.trendPanel.className = "trend-panel trend-neutral";
    el.trendText.textContent = "Hacen falta dos mediciones en campo para comparar ms.";
    return;
  }
  const last = sorted[sorted.length - 1];
  const prev = sorted[sorted.length - 2];
  const delta = Number(last.envio_ms || 0) - Number(prev.envio_ms || 0);
  const abs = Math.abs(delta);
  if (delta > 0) {
    el.trendLabel.textContent = `Sube +${abs} ms`;
    el.trendCard.className = "live-item trend-card-up";
    el.trendPanel.className = "trend-panel trend-up";
    el.trendText.textContent = `La última medición en campo es ${abs} ms más alta que la anterior.`;
  } else if (delta < 0) {
    el.trendLabel.textContent = `Baja -${abs} ms`;
    el.trendCard.className = "live-item trend-card-down";
    el.trendPanel.className = "trend-panel trend-down";
    el.trendText.textContent = `La última medición en campo es ${abs} ms más baja que la anterior.`;
  } else {
    el.trendLabel.textContent = "Estable 0 ms";
    el.trendCard.className = "live-item trend-card-neutral";
    el.trendPanel.className = "trend-panel trend-neutral";
    el.trendText.textContent = "Mismo ms que la medición anterior en campo.";
  }
}

function renderFieldTable(records) {
  const ordered = records.slice().reverse();
  const totalPages = Math.max(1, Math.ceil(ordered.length / state.tablePageSize));
  if (state.tablePage > totalPages) {
    state.tablePage = totalPages;
  }
  const start = (state.tablePage - 1) * state.tablePageSize;
  const pageRows = ordered.slice(start, start + state.tablePageSize);

  if (!pageRows.length) {
    el.recordsTbody.innerHTML = "<tr><td colspan='4'>Sin mediciones. Pulsa <strong>INICIAR</strong> para capturar cada 15 s.</td></tr>";
    el.pageInfo.textContent = "Pagina 1/1";
    el.prevPageBtn.disabled = true;
    el.nextPageBtn.disabled = true;
    return;
  }

  el.recordsTbody.innerHTML = pageRows.map((r) => {
    const msTxt = `${r.envio_ms} <span class="ms-hint">${fuenteMedicionCorta(r.fuente_medicion)}</span>`;
    return `<tr>
      <td>${r.hora}</td>
      <td>${r.lugar}</td>
      <td class="td-ms">${msTxt}</td>
      <td class="${cellInternetClass(r)}">${labelInternetEnPunto(r)}</td>
    </tr>`;
  }).join("");

  el.pageInfo.textContent = `Pagina ${state.tablePage}/${totalPages}`;
  el.prevPageBtn.disabled = state.tablePage <= 1;
  el.nextPageBtn.disabled = state.tablePage >= totalPages;
}

function renderServerTable(records) {
  const ordered = records.slice().reverse();
  const totalPages = Math.max(1, Math.ceil(ordered.length / state.tablePageSize));
  if (state.tablePageServer > totalPages) {
    state.tablePageServer = totalPages;
  }
  const start = (state.tablePageServer - 1) * state.tablePageSize;
  const pageRows = ordered.slice(start, start + state.tablePageSize);

  if (!pageRows.length) {
    el.serverRecordsTbody.innerHTML = "<tr><td colspan='5'>Sin envíos. Usa <strong>ENVIAR AHORA</strong> para subir a la hoja (verás POST y tiempo hasta confirmar en servidor).</td></tr>";
    el.pageInfoSrv.textContent = "Pagina 1/1";
    el.prevPageSrvBtn.disabled = true;
    el.nextPageSrvBtn.disabled = true;
    return;
  }

  el.serverRecordsTbody.innerHTML = pageRows.map((r) => {
    const msPost = r.envio_ms != null ? r.envio_ms : "—";
    const msSrv =
      r.ms_hasta_servidor != null && r.ms_hasta_servidor !== ""
        ? r.ms_hasta_servidor
        : "—";
    return `<tr>
      <td>${r.hora}</td>
      <td>${r.lugar}</td>
      <td class="td-ms">${msPost}</td>
      <td class="td-ms">${msSrv}</td>
      <td class="${cellInternetClass(r)}">${labelInternetEnPunto(r)}</td>
    </tr>`;
  }).join("");

  el.pageInfoSrv.textContent = `Pagina ${state.tablePageServer}/${totalPages}`;
  el.prevPageSrvBtn.disabled = state.tablePageServer <= 1;
  el.nextPageSrvBtn.disabled = state.tablePageServer >= totalPages;
}

function initChart() {
  if (typeof Chart === "undefined") {
    setStatusLine("Chart.js local no disponible, pero el guardado sigue funcionando.");
    return;
  }
  state.chart = new Chart(document.getElementById("lineChart"), {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: "Latencia en campo (cada 15 s · ms)",
          data: [],
          borderColor: "#0369a1",
          backgroundColor: "rgba(3, 105, 161, 0.14)",
          borderWidth: 2.5,
          pointRadius: 4,
          pointHoverRadius: 7,
          pointBackgroundColor: "#0369a1",
          pointBorderColor: "#ffffff",
          pointBorderWidth: 2,
          tension: 0,
          spanGaps: true
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      devicePixelRatio: Math.min(typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1, 2.5),
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          labels: {
            color: "#0f172a",
            font: { size: 12, weight: "600" },
            boxWidth: 14,
            padding: 14,
            usePointStyle: true
          }
        },
        tooltip: {
          backgroundColor: "rgba(15, 23, 42, 0.96)",
          titleColor: "#f8fafc",
          bodyColor: "#e2e8f0",
          borderColor: "#475569",
          borderWidth: 1,
          padding: 12,
          displayColors: true
        }
      },
      scales: {
        x: {
          title: {
            display: true,
            text: "Hora (medición cada 15 s)",
            color: "#1e293b",
            font: { size: 12, weight: "600" }
          },
          ticks: { color: "#475569", font: { size: 11 } },
          grid: { color: "rgba(100, 116, 139, 0.35)" }
        },
        y: {
          title: {
            display: true,
            text: "Latencia (ms)",
            color: "#1e293b",
            font: { size: 12, weight: "600" }
          },
          ticks: { color: "#475569", font: { size: 11 } },
          grid: { color: "rgba(100, 116, 139, 0.35)" },
          beginAtZero: true
        }
      }
    }
  });
}

function refreshChart(medicionesCampo) {
  if (!state.chart) return;
  const sorted = [...medicionesCampo]
    .filter((r) => r.tipo_envio === "ANALISIS")
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const lastN = sorted.slice(-60);
  state.chart.data.labels = lastN.map((r) => `${r.hora}`.trim() || "—");
  state.chart.data.datasets[0].data = lastN.map((r) => Number(r.envio_ms || 0));
  state.chart.update("none");
}

function syncBannerDefault() {
  applySyncBannerStandard();
}

async function refreshUI() {
  state.records = await dbGetAll();
  const mediciones = state.records.filter((r) => r.tipo_envio === "ANALISIS");
  const envios = state.records.filter((r) => r.tipo_envio === "MANUAL");
  state.fieldRecords = mediciones;
  state.serverRecords = envios;
  computeStats(state.records);
  updateTrend(mediciones);
  refreshChart(mediciones);
  renderFieldTable(mediciones);
  renderServerTable(envios);
  syncBannerDefault();
}

function getFormData() {
  return {
    lugar: el.lugarInput.value.trim(),
    etapa: el.etapaSelect.value || "",
    campo: el.campoSelect.value || "",
    mensaje: (el.mensajeInput.value || "").trim() || "prueba"
  };
}

function validateForm() {
  if (!getFormData().lugar) {
    Swal.fire({ icon: "warning", title: "Falta lugar", text: "Solo el lugar es obligatorio." });
    return false;
  }
  return true;
}

function buildSheetPayload(formData, horaCliente, teniaInternet, msCliente, uid) {
  return {
    mode: "test-red",
    uid: uid || undefined,
    lugar: formData.lugar,
    etapa: formData.etapa,
    campo: formData.campo,
    mensaje: formData.mensaje,
    hora: horaCliente,
    con_internet: teniaInternet ? "1" : "0",
    ms: msCliente == null ? "" : String(msCliente)
  };
}

function generateTestRedUid() {
  return "TR-" + Date.now() + "-" + Math.random().toString(36).substr(2, 7);
}

function fingerprintFromPayload(payload) {
  if (!payload) return "";
  return JSON.stringify({
    l: payload.lugar || "",
    e: payload.etapa || "",
    c: payload.campo || "",
    m: payload.mensaje || "",
    h: payload.hora || ""
  });
}

async function hasPendingDuplicateFingerprint(fp) {
  if (!fp) return false;
  const all = await dbGetAll();
  return all.some(
    (r) =>
      r.pendiente_envio === true &&
      r.tipo_envio === "MANUAL" &&
      fingerprintFromPayload(r.payload) === fp
  );
}

function estimateLocalMs() {
  const c = navigator.connection;
  if (c && typeof c.rtt === "number" && !Number.isNaN(c.rtt)) {
    return Math.round(c.rtt);
  }
  return 0;
}

/**
 * Latencia práctica: tiempo hasta completar petición HTTP (generate_204, mismo patrón que chequeos de conectividad).
 * Si falla, cae a navigator.connection.rtt. No es ICMP; es lo más estable que se puede en un navegador sin servidor propio.
 */
async function measureNetworkMs() {
  if (!navigator.onLine) {
    return { ms: 0, fuente: "offline" };
  }
  const t0 = performance.now();
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 8000);
    await fetch("https://connectivitycheck.gstatic.com/generate_204", {
      mode: "no-cors",
      cache: "no-store",
      signal: ctrl.signal
    });
    clearTimeout(to);
    const ms = Math.round(performance.now() - t0);
    if (ms >= 0 && ms < 60000) {
      return { ms: Math.max(ms, 1), fuente: "fetch204" };
    }
  } catch (_) {}
  const c = navigator.connection;
  if (c && typeof c.rtt === "number" && !Number.isNaN(c.rtt)) {
    return { ms: Math.round(c.rtt), fuente: "rtt" };
  }
  return { ms: 0, fuente: "sin_datos" };
}

async function postTestRedJson(payload) {
  const t0 = performance.now();
  await fetch(APP_CONFIG.endpointUrl, {
    method: "POST",
    mode: APP_CONFIG.fetchMode,
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  let dur = Math.round(performance.now() - t0);
  try {
    if (typeof performance !== "undefined" && performance.getEntriesByName) {
      const entries = performance.getEntriesByName(APP_CONFIG.endpointUrl);
      const last = entries[entries.length - 1];
      if (last && typeof last.duration === "number" && last.duration > 0) {
        dur = Math.round(last.duration);
      }
    }
  } catch (_) {}
  return { dur };
}

let jsonpCallbackSeq = 0;

function fetchGetJsonp(url) {
  return new Promise((resolve, reject) => {
    const name = "testRedJsonp_" + Date.now() + "_" + (++jsonpCallbackSeq) + "_" + Math.random().toString(36).slice(2, 10);
    const sep = url.indexOf("?") >= 0 ? "&" : "?";
    const scriptUrl = url + sep + "callback=" + encodeURIComponent(name);

    let settled = false;
    let timerId = null;
    const script = document.createElement("script");

    const removeScript = () => {
      try {
        if (script.parentNode) script.remove();
      } catch (_) {}
    };

    const stubCallbackIfNeeded = () => {
      try {
        window[name] = function () {
          try {
            delete window[name];
          } catch (_) {}
        };
      } catch (_) {}
    };

    const cleanupSuccess = () => {
      if (timerId != null) clearTimeout(timerId);
      removeScript();
      try {
        delete window[name];
      } catch (_) {}
    };

    window[name] = (data) => {
      if (settled) return;
      settled = true;
      cleanupSuccess();
      resolve(data || { ok: false, error: "Respuesta invalida" });
    };

    timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      removeScript();
      stubCallbackIfNeeded();
      reject(new Error("Timeout JSONP"));
    }, APP_CONFIG.jsonpGetTimeoutMs);

    script.onerror = () => {
      if (settled) return;
      settled = true;
      removeScript();
      if (timerId != null) clearTimeout(timerId);
      stubCallbackIfNeeded();
      reject(new Error("Fallo carga JSONP"));
    };
    script.src = scriptUrl;
    document.head.appendChild(script);
  });
}

async function verificarTestRedSubido(uid) {
  if (!uid || !navigator.onLine) return false;
  const sep = APP_CONFIG.endpointUrl.indexOf("?") >= 0 ? "&" : "?";
  const base =
    APP_CONFIG.endpointUrl +
    sep +
    "test_red_verificar=1&uid=" +
    encodeURIComponent(String(uid));
  for (let i = 0; i < 4; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 400));
    try {
      const out = await fetchGetJsonp(base);
      if (out && out.ok === true && out.existe === true) return true;
    } catch (_) {}
  }
  return false;
}

function isNetworkFailure(err) {
  if (!err) return false;
  const msg = String(err.message || err);
  return /failed to fetch|network|load failed|aborted|timeout/i.test(msg);
}

/** Ciclo INICIAR: mide red (HTTP + fallback RTT), guarda punto de caminata en IndexedDB. */
async function recordLocalAnalysisSample() {
  const f = getFormData();
  const now = new Date();
  const { date, time } = formatDateTime(now);
  let estado = "ERROR";
  let envioMs = 0;
  let fuente = "sin_datos";

  updateSyncBannerActivity("Midiendo red (HTTP)...");
  try {
    if (!navigator.onLine) {
      estado = "SIN RED";
      envioMs = 0;
      fuente = "offline";
    } else {
      const m = await measureNetworkMs();
      envioMs = m.ms;
      fuente = m.fuente;
      if (m.fuente === "sin_datos" || m.ms === 0) {
        estado = "ERROR";
      } else {
        estado = "LOCAL";
      }
    }
  } catch (err) {
    console.error("[analisis local]", err);
    estado = "ERROR";
  }

  await dbAdd({
    fecha: date,
    hora: time,
    lugar: f.lugar,
    etapa: f.etapa,
    campo: f.campo,
    mensaje: f.mensaje,
    tipo_envio: "ANALISIS",
    envio_ms: envioMs,
    fuente_medicion: fuente,
    estado,
    enviado: false,
    createdAt: nowIso(),
    pendiente_envio: false,
    intentos: 0,
    server_row: null,
    server_message: "",
    tenia_internet: navigator.onLine
  });
  const zone = [f.etapa, f.campo].filter(Boolean).join("-");
  const netLabel = labelInternetEnPunto({ tenia_internet: navigator.onLine });
  const fuenteTxt = fuente === "fetch204" ? "ping HTTP" : fuente === "rtt" ? "RTT" : fuente;
  setStatusLine(`${f.lugar}${zone ? ` ${zone}` : ""} | ${time} | ${envioMs} ms (${fuenteTxt}) | ${netLabel} | ${detalleEstadoDisplay(estado)}`);
  await refreshUI();
}

async function sendMeasurementManual() {
  const tipoEnvio = "MANUAL";
  const f = getFormData();
  const started = performance.now();
  const now = new Date();
  const { date, time } = formatDateTime(now);
  const horaCliente = `${date} ${time}`;
  const teniaInternet = navigator.onLine;
  const uid = generateTestRedUid();

  let estado = "ERROR";
  let enviado = false;
  let envioMs = 0;
  let pendiente = false;
  let serverMsg = "";
  let sheetPayload = null;

  const msHoja = String(
    navigator.connection && typeof navigator.connection.rtt === "number"
      ? Math.round(navigator.connection.rtt)
      : 0
  );
  sheetPayload = buildSheetPayload(f, horaCliente, teniaInternet, teniaInternet ? msHoja : "0", uid);

  if (await hasPendingDuplicateFingerprint(fingerprintFromPayload(sheetPayload))) {
    await Swal.fire({
      icon: "info",
      title: "Ya en cola",
      text: "Hay un envío manual pendiente con los mismos datos (lugar, hora cliente, etc.). Espera a que suba o revisa la cola."
    });
    return;
  }

  console.log("[POST] endpoint:", APP_CONFIG.endpointUrl, "mode:", APP_CONFIG.fetchMode, "uid:", uid);

  try {
    if (!teniaInternet) {
      envioMs = 0;
      estado = "SIN RED";
      pendiente = true;
      serverMsg = "Sin red; queda en cola (mismo uid al reintentar)";
    } else {
      updateSyncBannerActivity("Enviando...");
      console.log("[POST] JSON (no-cors):", sheetPayload);
      const { dur } = await postTestRedJson(sheetPayload);
      envioMs = dur;
      updateSyncBannerActivity("Verificando en servidor...");
      const verificado = await verificarTestRedSubido(uid);
      if (verificado) {
        estado = "OK";
        enviado = true;
        pendiente = false;
        serverMsg = "Guardado en hoja (verificado por GET)";
      } else {
        estado = "PENDIENTE";
        enviado = false;
        pendiente = true;
        serverMsg = "POST enviado; sin confirmación GET — queda pendiente de reintento";
      }
    }
  } catch (err) {
    envioMs = Math.round(performance.now() - started);
    const netFail = isNetworkFailure(err);
    if (netFail || !navigator.onLine) {
      estado = !navigator.onLine ? "SIN RED" : "ERROR RED";
      pendiente = true;
    } else {
      estado = "ERROR";
      pendiente = false;
    }
    serverMsg = String(err && err.message);
    console.error("[POST] error:", err);
    sheetPayload = buildSheetPayload(f, horaCliente, teniaInternet, msHoja, uid);
  }

  const ms_hasta_servidor = Math.round(performance.now() - started);

  const record = {
    fecha: date,
    hora: time,
    lugar: f.lugar,
    etapa: f.etapa,
    campo: f.campo,
    mensaje: f.mensaje,
    tipo_envio: tipoEnvio,
    uid,
    envio_ms: envioMs,
    ms_hasta_servidor,
    estado,
    enviado,
    createdAt: nowIso(),
    pendiente_envio: pendiente,
    intentos: 1,
    server_row: null,
    server_message: serverMsg,
    tenia_internet: teniaInternet,
    payload: sheetPayload
  };
  await dbAdd(record);
  const zone = [f.etapa, f.campo].filter(Boolean).join("-");
  const netLabel = labelInternetEnPunto({ tenia_internet: teniaInternet });
  setStatusLine(`${f.lugar}${zone ? ` ${zone}` : ""} | ${time} | POST ${envioMs} ms · hasta servidor ${ms_hasta_servidor} ms | ${netLabel} | ${detalleEstadoDisplay(estado)}`);
  await refreshUI();
  if (navigator.onLine) {
    await processPendingQueue();
  }
  await refreshUI();
  if (!state.queueSending) {
    const pend = getPendingCount(state.records);
    if (estado === "ERROR" && navigator.onLine && pend === 0) {
      setSyncStatus("sync-error", `${buildSyncBannerText(pend, "")} · Error al enviar`);
    } else {
      applySyncBannerStandard(pend);
    }
  }
}

async function runAnalysisCycle() {
  await recordLocalAnalysisSample();
}

async function processPendingQueue() {
  if (state.queueSending || !navigator.onLine) {
    return;
  }

  const all = await dbGetAll();
  const pending = all
    .filter((r) => r.pendiente_envio === true)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  if (!pending.length) {
    return;
  }

  state.queueSending = true;
  updateSyncBannerActivity("Subiendo cola...", pending.length);

  for (const rec of pending) {
    try {
      const horaStr = [rec.fecha, rec.hora].filter(Boolean).join(" ").trim() || formatDateTime(new Date()).date;
      const tieneNet = navigator.onLine;
      let payload =
        rec.payload ||
        buildSheetPayload(
          {
            lugar: rec.lugar || "",
            etapa: rec.etapa || "",
            campo: rec.campo || "",
            mensaje: rec.mensaje || "prueba"
          },
          horaStr,
          tieneNet,
          String(rec.envio_ms != null ? rec.envio_ms : 0),
          rec.uid
        );
      if (!payload.uid) {
        const u = rec.uid || generateTestRedUid();
        payload = { ...payload, uid: u };
      }
      const uid = payload.uid;
      console.log("[POST][queue] JSON (no-cors):", payload);
      const { dur } = await postTestRedJson(payload);
      rec.envio_ms = dur;
      rec.payload = payload;
      rec.uid = uid;
      updateSyncBannerActivity("Verificando cola...", pending.length);
      const verificado = await verificarTestRedSubido(uid);
      if (!verificado) {
        rec.estado = "PENDIENTE";
        rec.pendiente_envio = true;
        rec.enviado = false;
        rec.server_message = "Cola: sin verificación GET; reintento";
        rec.intentos = Number(rec.intentos || 1) + 1;
        await dbPut(rec);
        continue;
      }
      rec.enviado = true;
      rec.pendiente_envio = false;
      rec.estado = "OK";
      rec.server_message = "Cola enviada (verificado)";
      rec.intentos = Number(rec.intentos || 1) + 1;
      rec.ms_hasta_servidor = Math.round(Date.now() - new Date(rec.createdAt).getTime());
      await dbPut(rec);
    } catch (err) {
      const netFail = isNetworkFailure(err);
      rec.estado = !navigator.onLine ? "SIN RED" : (netFail ? "ERROR RED" : "ERROR");
      rec.pendiente_envio = !navigator.onLine || netFail;
      rec.intentos = Number(rec.intentos || 1) + 1;
      await dbPut(rec);
      console.error("[POST][queue] error:", err);
      if (!navigator.onLine) {
        break;
      }
    }
  }

  state.queueSending = false;
  await refreshUI();
}

function setCycleProgress(percent) { el.cycleProgressBar.style.width = `${Math.max(0, Math.min(100, percent))}%`; }
function updateCycleUi() {
  if (!state.running) { el.nextSendLabel.textContent = "--:--"; setCycleProgress(0); return; }
  const elapsed = Date.now() - state.cycleStartedAt;
  const remaining = Math.max(0, APP_CONFIG.intervalMs - elapsed);
  el.nextSendLabel.textContent = `00:${String(Math.ceil(remaining / 1000)).padStart(2, "0")}`;
  setCycleProgress((elapsed / APP_CONFIG.intervalMs) * 100);
}

function setRunningUi(isRunning) {
  state.running = isRunning;
  el.startBtn.disabled = isRunning;
  el.stopBtn.disabled = !isRunning;
  el.lugarInput.disabled = isRunning;
  if (isRunning) {
    state.cycleStartedAt = Date.now();
    if (!state.uiTimerId) state.uiTimerId = setInterval(updateCycleUi, 250);
  } else {
    if (state.uiTimerId) clearInterval(state.uiTimerId);
    state.uiTimerId = null;
    updateCycleUi();
  }
}

async function onStart() {
  if (!validateForm() || state.running) return;
  setRunningUi(true);
  state.cycleStartedAt = Date.now();
  await runAnalysisCycle();
  state.timerId = setInterval(() => {
    state.cycleStartedAt = Date.now();
    if (state.cycleBusy) {
      return;
    }
    state.cycleBusy = true;
    runAnalysisCycle()
      .catch((err) => console.error("Error ciclo:", err))
      .finally(() => {
        state.cycleBusy = false;
      });
  }, APP_CONFIG.intervalMs);
}

function onStop() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
  state.cycleBusy = false;
  setRunningUi(false);
  setStatusLine("Proceso detenido.");
  void refreshUI();
}

async function onSendNow() {
  if (!validateForm()) return;
  el.sendNowBtn.disabled = true;
  try { await sendMeasurementManual(); } finally { el.sendNowBtn.disabled = false; }
}

async function onClearHistory() {
  const confirm = await Swal.fire({
    icon: "warning",
    title: "Borrar historial",
    text: "Se eliminara todo el historial local (tabla, PDF y Excel).",
    showCancelButton: true,
    confirmButtonText: "Si, borrar todo",
    cancelButtonText: "Cancelar"
  });
  if (!confirm.isConfirmed) {
    return;
  }
  await dbClearAll();
  state.tablePage = 1;
  state.tablePageServer = 1;
  await refreshUI();
  setStatusLine("Historial eliminado.");
  Swal.fire({ icon: "success", title: "Listo", text: "Se borro todo el historial." });
}

function toCsv(records) {
  const headers = ["fecha", "hora", "lugar", "etapa", "campo", "mensaje", "tipo_envio", "latencia_ms", "fuente_medicion", "ms_hasta_servidor", "internet", "detalle", "enviado"];
  const lines = [headers.join(",")];
  records.forEach((r) => {
    lines.push([
      r.fecha, r.hora, `"${String(r.lugar).replaceAll('"', '""')}"`,
      r.etapa || "", r.campo || "", `"${String(r.mensaje).replaceAll('"', '""')}"`,
      r.tipo_envio,
      r.envio_ms,
      r.fuente_medicion || "",
      r.ms_hasta_servidor != null && r.ms_hasta_servidor !== "" ? r.ms_hasta_servidor : "",
      `"${labelInternetEnPunto(r).replaceAll('"', '""')}"`,
      `"${detalleEstadoDisplay(r.estado).replaceAll('"', '""')}"`,
      r.enviado
    ].join(","));
  });
  return lines.join("\n");
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exportCsv(records, stamp) { downloadBlob(`reporte-red-${stamp}.csv`, toCsv(records), "text/csv;charset=utf-8"); }
function exportExcel(records, stamp) {
  const rows = records.map((r) => `<tr>
    <td>${r.fecha || ""}</td><td>${r.hora || ""}</td><td>${r.lugar || ""}</td><td>${r.envio_ms ?? ""}</td>
    <td>${labelInternetEnPunto(r)}</td><td>${detalleEstadoDisplay(r.estado)}</td>
  </tr>`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><table border="1">
    <tr><th>fecha</th><th>hora</th><th>lugar</th><th>latencia_ms</th><th>internet</th><th>detalle</th></tr>
    ${rows}
  </table></body></html>`;
  downloadBlob(`reporte-red-${stamp}.xls`, html, "application/vnd.ms-excel;charset=utf-8");
}

function exportPdf(records, stamp) {
  if (!window.jspdf || !window.jspdf.jsPDF) return;
  const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  let y = 24;
  doc.setFillColor(14, 165, 233); doc.rect(0, 0, w, 70, "F");
  doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.text("Latencia e internet — campo", 24, 36);
  doc.setFontSize(10); doc.text(`Generado: ${new Date().toLocaleString("es-ES")}`, 24, 54);
  const con = records.filter((r) => r.tenia_internet === true).length;
  const sin = records.filter((r) => r.tenia_internet === false).length;
  const avg = Math.round(records.reduce((a, r) => a + Number(r.envio_ms || 0), 0) / Math.max(records.length, 1));
  y = 92;
  doc.setTextColor(15, 23, 42); doc.setFontSize(11);
  doc.text(`Registros: ${records.length} | Con internet: ${con} | Sin internet: ${sin} | Latencia media: ${avg} ms`, 24, y);
  y += 20;

  const headers = ["Fecha", "Hora", "Lugar", "Ms", "Internet", "Detalle"];
  const tableWidth = 520;
  const colWidths = [72, 58, 118, 44, 72, 156];
  const rowH = 18;
  const tableX = (w - tableWidth) / 2;

  const drawHeader = () => {
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.6);
    doc.rect(tableX, y, tableWidth, rowH, "F");
    doc.rect(tableX, y, tableWidth, rowH);

    let x = tableX;
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10);
    headers.forEach((hText, idx) => {
      const cw = colWidths[idx];
      if (idx > 0) {
        doc.line(x, y, x, y + rowH);
      }
      doc.text(hText, x + cw / 2, y + 12, { align: "center" });
      x += cw;
    });
    y += rowH;
  };

  drawHeader();
  doc.setFontSize(9);
  records.forEach((r) => {
    if (y + rowH > h - 30) {
      doc.addPage();
      y = 30;
      drawHeader();
    }
    const row = [
      r.fecha || "-",
      r.hora || "-",
      r.lugar || "-",
      String(r.envio_ms ?? "-"),
      labelInternetEnPunto(r),
      detalleEstadoDisplay(r.estado)
    ];
    let x = tableX;
    row.forEach((cell, idx) => {
      const cw = colWidths[idx];
      doc.rect(x, y, cw, rowH);
      doc.text(String(cell).slice(0, 24), x + cw / 2, y + 12, { align: "center" });
      x += cw;
    });
    y += rowH;
  });
  doc.save(`reporte-red-${stamp}.pdf`);
}

async function onExport() {
  const records = await dbGetAll();
  if (!records.length) {
    Swal.fire({ icon: "info", title: "Sin datos", text: "Aun no hay registros para exportar." });
    return;
  }
  const choice = await Swal.fire({
    icon: "question",
    title: "Elegir formato",
    text: "Selecciona que deseas descargar",
    showCancelButton: true,
    showDenyButton: true,
    confirmButtonText: "PDF",
    denyButtonText: "Excel",
    cancelButtonText: "Cancelar"
  });

  if (choice.isDismissed) {
    return;
  }

  const stamp = new Date().toISOString().replaceAll(":", "-");
  if (choice.isConfirmed) {
    exportPdf(records, stamp);
    Swal.fire({ icon: "success", title: "Exportado", text: "PDF descargado." });
    return;
  }
  if (choice.isDenied) {
    exportExcel(records, stamp);
    Swal.fire({ icon: "success", title: "Exportado", text: "Excel descargado." });
  }
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try { await navigator.serviceWorker.register("./service-worker.js"); } catch (err) { console.error("Error SW:", err); }
}

async function boot() {
  populateSelects();
  el.startBtn.addEventListener("click", onStart);
  el.stopBtn.addEventListener("click", onStop);
  el.sendNowBtn.addEventListener("click", onSendNow);
  el.clearHistoryBtn.addEventListener("click", () => {
    onClearHistory().catch((err) => console.error("Error limpiando historial:", err));
  });
  el.exportBtn.addEventListener("click", onExport);
  el.prevPageBtn.addEventListener("click", () => {
    if (state.tablePage > 1) {
      state.tablePage -= 1;
      renderFieldTable(state.fieldRecords);
    }
  });
  el.nextPageBtn.addEventListener("click", () => {
    const n = state.fieldRecords.length;
    const totalPages = Math.max(1, Math.ceil(n / state.tablePageSize));
    if (state.tablePage < totalPages) {
      state.tablePage += 1;
      renderFieldTable(state.fieldRecords);
    }
  });
  el.prevPageSrvBtn.addEventListener("click", () => {
    if (state.tablePageServer > 1) {
      state.tablePageServer -= 1;
      renderServerTable(state.serverRecords);
    }
  });
  el.nextPageSrvBtn.addEventListener("click", () => {
    const n = state.serverRecords.length;
    const totalPages = Math.max(1, Math.ceil(n / state.tablePageSize));
    if (state.tablePageServer < totalPages) {
      state.tablePageServer += 1;
      renderServerTable(state.serverRecords);
    }
  });
  initChart();
  await refreshUI();
  window.addEventListener("online", () => {
    refreshUI()
      .catch((err) => console.error("Error refresh UI:", err))
      .then(() => processPendingQueue().catch((err) => console.error("Error cola online:", err)));
  });
  window.addEventListener("offline", () => {
    refreshUI().catch((err) => console.error("Error refresh UI offline:", err));
  });
  await processPendingQueue();
  updateCycleUi();
  if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  await registerServiceWorker();
}

boot().catch((err) => console.error("Error init:", err));
