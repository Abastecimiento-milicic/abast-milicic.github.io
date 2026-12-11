(function() {
  function _fmtPct(v) { if (v == null || isNaN(v)) return ""; const n = Math.round(v * 10) / 10; return n.toString().replace(".", ",") + "%"; }
  function _fmtNum1(v) { if (v == null || isNaN(v)) return ""; const n = Math.round(v * 10) / 10; return n.toString().replace(".", ","); }

  function makeDemoraAnnotations(xs, ys) {
    const ann = [];
    for (let i = 0; i < xs.length; i++) {
      const y = ys[i];
      if (y == null || isNaN(y)) continue;
      ann.push({
        x: xs[i],
        y: y,
        xref: "x",
        yref: "y2",
        text: Math.round(y) + " d",
        showarrow: true,
        arrowhead: 2,
        arrowsize: 1,
        arrowwidth: 1,
        ax: 0,
        ay: -18,
        bgcolor: "rgba(255,255,255,0.85)",
        bordercolor: "rgba(0,0,0,0.25)",
        borderwidth: 1,
        borderpad: 3,
        font: { size: 11, color: "#111" },
        align: "center"
      });
    }
    return ann;
  }

  function toNumAny(v) {
    if (v == null) return NaN;
    if (typeof v === "number") return v;
    const s = String(v).trim();
    if (!s) return NaN;
    let numStr = s;
    if (numStr.includes(",")) numStr = numStr.replace(/\./g, "").replace(",", ".");
    const n = parseFloat(numStr);
    return isNaN(n) ? NaN : n;
  }

  /* ============================
     CONFIG (Multi-Sector: Abastecimiento / Compras)
  ============================ */
  const SECTOR_CSV_URLS = {
    abastecimiento: "data/CUMPLIMIENTO_OPTIMIZADO.csv",
    compras: "data - compras/R1 - REPORTE CUMPLIMIENTO COMPRAS ACUMULADO.csv", almacen: "data - almacen/ALMACEN.csv", sede: "data - sede/CUMPLIMIENTO_SEDE.csv", sede_reap: "data - sede/R1 - REPORTE CUMPLIMIENTO REAP ACUMULADO.csv", sede_pi: "data - sede/R1 - REPORTE CUMPLIMIENTO PI ACUMULADO.csv"
  };
  let currentSector = "abastecimiento";
  let csvUrl = SECTOR_CSV_URLS.abastecimiento;
  const DELIM = ";";

  const FECHA_COL = "FECHA ENTREGA ESPERADA";
  let DEMORA_COL = "DIAS DE DEMORA";

  function avgDelay(rows) {
    let s = 0, c = 0;
    for (const r of rows) {
      const v = toNumAny(r[DEMORA_COL]);
      if (!isNaN(v)) { s += v; c++; }
    }
    return c ? (s / c) : NaN;
  }
  const CLIENT_CANDIDATES = ["CLIENTE / OBRA", "CLIENTE NRO.", "CLIENTE"];

  const CLASIF2_CANDIDATES = ["CLASIFICACION 2", "CLASIFICACIÓN 2", "CLASIFICACION2", "CLASIFICACION_2", "CLASIFICACION", "GCCLASIFICACION"];
  const GCOC_CANDIDATES = ["GRUPO DE COMPRAS OC", "GRUPO DE COMPRAS_OC", "GRUPO DE COMPRA OC"];
  const CENTRO_CANDIDATES = ["CENTRO"];

  let AT_COL = "ENTREGADOS AT";
  let FT_COL = "ENTREGADOS FT";
  let NO_COL = "NO ENTREGADOS";

  function syncMetricColsFromHeaders(hdrs) {
    if (hdrs.includes("RESPONDIDO AT")) { AT_COL = "RESPONDIDO AT"; FT_COL = "RESPONDIDO FT"; NO_COL = "NO RESPONDIDO"; DEMORA_COL = hdrs.includes("dDIAS DEMORA") ? "dDIAS DEMORA" : "DIAS DE DEMORA"; } else if (hdrs.includes("CUMPLIDO AT") && !hdrs.includes("ENTREGADOS AT")) { DEMORA_COL = "DIAS DE DEMORA";
      AT_COL = "CUMPLIDO AT";
      FT_COL = "CUMPLIDO FT";
      NO_COL = hdrs.includes("NO CUMPLIDO ALMACEN") ? "NO CUMPLIDO ALMACEN" : "NO CUMPLIDO COMPRAS";
    } else {
      AT_COL = "ENTREGADOS AT";
      FT_COL = "ENTREGADOS FT";
      NO_COL = "NO ENTREGADOS"; DEMORA_COL = "DIAS DE DEMORA";
    }
  }

  /* ============================
     COLORES (match KPIs)
  ============================ */
  const COLORS = {
    blue: "#3b82f6",
    green: "#10b981",
    amber: "#f59e0b",
    red: "#ef4444",
    purple: "#7c3aed",
    grid: "rgba(15, 23, 42, 0.10)",
    text: "#0f172a",
    muted: "#64748b",
  };

  /* ============================
     GLOBAL (Isolated inside IIFE)
  ============================ */
  let data = [];
  let headers = [];

  let CLIENT_COL = null;
  let CLASIF2_COL = null;
  let GCOC_COL = null;
  let CENTRO_COL = null; let OPERADOR_COL = null; let PROVEEDOR_COL = null; let SOLO_ABAST_COL = null;

  let useFinalColumns = false;

  let chartMes = null;
  let chartTendencia = null;
  let chartMesResizeBound = false;
  let chartTendenciaResizeBound = false;

  let hiddenChartMonths = new Set();
  let currentChartRows = [];
  let availableChartMonths = [];

  /* ============================
     HELPERS
  ============================ */
  const clean = (v) => (v ?? "").toString().replace(/&#160;|&nbsp;/gi, " ").trim();

  function setText(id, txt) {
    const el = document.getElementById(id);
    if (el) el.textContent = txt ?? "";
  }

  function setHTML(id, html) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html ?? "";
  }

  function toNumber(v) {
    let x = clean(v);
    if (!x) return 0;
    x = x.replace(/\s/g, "");
    if (x.includes(",")) x = x.replace(/\./g, "").replace(",", ".");
    const n = Number(x);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(n) {
    return Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  }

  function deltaInfo(curr, prev) {
    if (!isFinite(curr) || !isFinite(prev)) return { text: "", diff: NaN };
    const diff = curr - prev;
    const eps = 0.000001;
    if (Math.abs(diff) < eps) return { text: "• 0,0%", diff: 0 };
    const arrow = diff > 0 ? "▲" : "▼";
    const txt = `${arrow} ${(Math.abs(diff) * 100).toFixed(1).replace(".", ",")}%`;
    return { text: txt, diff };
  }

  function setDelta(el, text, cls) {
    if (!el) return;
    el.className = "cumpl-kpi-sub kpi-sub-strong";
    if (cls && cls !== "delta-neutral" && text.includes(" · ")) {
      const parts = text.split(" · ");
      el.innerHTML = `<span>${parts[0]}</span> <span class="${cls}">· ${parts[1]}</span>`;
    } else {
      if (cls) el.classList.add(cls);
      el.textContent = text;
    }
  }

  function fmtPct01(x) {
    if (!isFinite(x)) return "-";
    return (x * 100).toFixed(1).replace(".", ",") + "%";
  }

  function isCumplOk01(x) {
    const target = (currentSector === "compras") ? 75 : 78;
    return isFinite(x) && (Math.round(x * 1000) / 10) >= target;
  }

  function safeFilePart(s) {
    return clean(s).replace(/[^\w\-]+/g, "_").slice(0, 80) || "Todos";
  }

  function showError(msg) {
    setHTML("cumpl_msg", `<div class="error">${msg}</div>`);
  }

  /* ============================
     DATE PARSING
  ============================ */
  function parseDateAny(s) {
    const t = clean(s);
    if (!t) return null;

    if (/^\d{4,5}$/.test(t)) {
      const serial = parseInt(t, 10);
      if (serial > 30000 && serial < 60000) {
        const utcDays = serial - 25569;
        const ms = utcDays * 86400 * 1000;
        const d = new Date(ms);
        return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      }
    }

    let m = t.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);

    m = t.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);

    return null;
  }

  function monthKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function getMonthKeyFromRow(r) {
    const d = parseDateAny(r[FECHA_COL]);
    return d ? monthKey(d) : null;
  }

  /* ============================
     CSV parser (quotes safe)
  ============================ */
  function parseDelimited(text, delimiter = ";") {
    const result = Papa.parse(text, { delimiter: delimiter, skipEmptyLines: true });
    return result.data;
  }

  /* ============================
     SELECT UTIL
  ============================ */
  function fillSelect(selectId, values, placeholder = "Todos") {
    const sel = document.getElementById(selectId);
    if (!sel) return;

    const prevSet = new Set([...sel.selectedOptions].map(o => o.value));

    sel.innerHTML = "";

    const optAll = document.createElement("option");
    optAll.value = "__ALL__";
    optAll.textContent = placeholder;
    sel.appendChild(optAll);

    for (const v of values) {
      const o = document.createElement("option");
      o.value = v;
      const normVal = clean(v).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const displayText = normVal === "PANOL" ? "ALMACÉN" : v;
      o.textContent = displayText;
      sel.appendChild(o);
    }

    const hasPrev = [...prevSet].some(v => v && v !== "__ALL__");
    if (!hasPrev) {
      optAll.selected = true;
    } else {
      optAll.selected = false;
      [...sel.options].forEach(o => {
        if (prevSet.has(o.value)) o.selected = true;
      });
      enforceAllOption(sel);
    }
  }

  function uniqSorted(arr) {
    return [...new Set(arr.map(clean).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  }

  /* ============================
     FILTERS
  ============================ */
  function enforceAllOption(sel) {
    if (!sel) return;
    const allOpts = [...sel.options].filter(o => o.value === "__ALL__" || o.value === "" || (o.value || '').toLowerCase() === 'todos' || (o.value || '').toLowerCase() === 'todas');
    const specificSelected = [...sel.selectedOptions].filter(o => !allOpts.includes(o));

    if (specificSelected.length > 0) {
      allOpts.forEach(o => { o.selected = false; });
    } else {
      allOpts.forEach(o => { o.selected = true; });
    }
  }

  function getSelValues(id) {
    const sel = document.getElementById(id);
    if (!sel) return [];
    enforceAllOption(sel);
    const vals = [...sel.selectedOptions].map(o => o.value);
    if (!vals.length) return [];
    if (vals.includes("__ALL__")) return [];
    return vals.filter(v => v !== "");
  }

  function selLabel(id) {
    const v = getSelValues(id);
    return v.length ? v.join("-") : "Todos";
  }

  const MONTH_NAMES = {
    "01": "ENERO", "02": "FEBRERO", "03": "MARZO", "04": "ABRIL",
    "05": "MAYO", "06": "JUNIO", "07": "JULIO", "08": "AGOSTO",
    "09": "SEPTIEMBRE", "10": "OCTUBRE", "11": "NOVIEMBRE", "12": "DICIEMBRE"
  };

  function updateMesTitleFromSelect() {
    const titleEl = document.getElementById("cumpl_panelMesTitle");
    const colSub = document.getElementById("cumpl_colMesSub");
    if (!titleEl) return;

    const ms = getSelValues("cumpl_mesSelect");

    if (!ms.length) {
      titleEl.textContent = "TODOS LOS MESES";
      if (colSub) colSub.textContent = "Todos los meses";
      return;
    }

    if (ms.length > 1) {
      titleEl.textContent = `${ms.length} MESES SELECCIONADOS`;
      if (colSub) colSub.textContent = `${ms.length} meses`;
      return;
    }

    const [year, month] = String(ms[0]).split("-");
    const mesTxt = MONTH_NAMES[month] || month || ms[0];

    const label = `${mesTxt} ${year || ""}`.trim();
    titleEl.textContent = label;
    if (colSub) colSub.textContent = label;
  }

  function getSingleMes(months) {
    const ms = getSelValues("cumpl_mesSelect");
    if (!months || !months.length) {
      return ms.length ? ms[ms.length - 1] : "";
    }
    if (!ms.length) return months[months.length - 1] || "";
    const set = new Set(ms);
    let last = "";
    for (const m of months) {
      if (set.has(m)) last = m;
    }
    return last || ms[ms.length - 1] || "";
  }

  function rowsByClienteBase() {
    const cs = getSelValues("cumpl_clienteSelect");
    let rows = cs.length ? data.filter(r => cs.includes(clean(r[CLIENT_COL]))) : data;

    if (CLASIF2_COL && currentSector === "abastecimiento") {
      const equiposNorm = "EQUIPOS MENORES".normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const almacenNorm = "ALMACEN".normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      rows = rows.map(r => {
        const val = clean(r[CLASIF2_COL]).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (val === equiposNorm || val === almacenNorm) {
          return { ...r, [CLASIF2_COL]: "ALMACÉN" };
        }
        return r;
      });
    }

    return rows;
  }

  function filteredRowsNoMes() {
    let rows = rowsByClienteBase();

    const c2s = getCheckedClasif2();
    if (c2s.length && CLASIF2_COL) rows = rows.filter(r => c2s.includes(clean(r[CLASIF2_COL])));
    const gcs = getSelValues("cumpl_gcocSelect");
    if (gcs.length && GCOC_COL) rows = rows.filter(r => gcs.includes(clean(r[GCOC_COL])));
    
    const cents = getSelValues("centroSelect");
    if (cents.length && CENTRO_COL) rows = rows.filter(r => cents.includes(clean(r[CENTRO_COL]))); if (currentSector === "compras") { const ops = getSelValues("cumpl_operadorSelect"); if (ops.length && OPERADOR_COL) rows = rows.filter(r => ops.includes(clean(r[OPERADOR_COL]))); const provs = getSelValues("cumpl_proveedorSelect"); if (provs.length && PROVEEDOR_COL) rows = rows.filter(r => provs.includes(clean(r[PROVEEDOR_COL]))); const sa = getSelValues("cumpl_soloAbastSelect"); if (sa.length && SOLO_ABAST_COL) rows = rows.filter(r => { const raw = clean(r[SOLO_ABAST_COL]).toUpperCase(); let mapped = ""; if (raw === "1" || raw === "ABASTECIMIENTO" || raw === "SI" || raw === "SÍ") { mapped = "Abastecimiento"; } else if (raw === "2" || raw === "EQUIPOS") { mapped = "Equipos"; } return sa.includes(mapped); }); }
    if (currentSector === "almacen") {
      const bases = getSelValues("cumpl_baseAlmacenSelect");
      if (bases.length) {
        const wantRos = bases.includes("BASE ROS");
        const wantSj = bases.includes("BASE SJ");
        rows = rows.filter(r => {
          const isRos = clean(r["BASE ROS"]) === "1" || clean(r["BASE ROS"]).startsWith("1");
          const isSj = clean(r["BASE SJ"]) === "1" || clean(r["BASE SJ"]).startsWith("1");
          if (wantRos && wantSj) return isRos || isSj;
          if (wantRos) return isRos;
          if (wantSj) return isSj;
          return true;
        });
      }
    }
    
    return rows;
  }

  function filteredRowsByAll() {
    const rows = filteredRowsNoMes();
    const ms = getSelValues("cumpl_mesSelect");
    if (!ms.length) return rows;
    const set = new Set(ms);
    return rows.filter(r => set.has(getMonthKeyFromRow(r)));
  }

  /* ============================
     SELECTS
  ============================ */
  function renderClientes() {
    const clientes = uniqSorted(data.map(r => r[CLIENT_COL]));
    fillSelect("cumpl_clienteSelect", clientes, "Todos");
  }

  function renderCentros() {
    const hint = document.getElementById("centroHint");
    if (!CENTRO_COL) {
      if (hint) hint.textContent = "Columna: (no encontrada)";
      const sel = document.getElementById("centroSelect");
      if (sel) { sel.disabled = true; sel.innerHTML = `<option value="">Todos</option>`; }
      return;
    }
    if (hint) hint.textContent = `Columna: ${CENTRO_COL}`;
    const vals = uniqSorted(data.map(r => r[CENTRO_COL]));
    const sel = document.getElementById("centroSelect"); 
    if (sel) sel.disabled = false;
    fillSelect("centroSelect", vals, "Todos");
  }
    function renderAlmacenExtraFilters() {
    const sel = document.getElementById("cumpl_baseAlmacenSelect");
    if (!sel) return;
    const isAlmacen = currentSector === "almacen";
    const wrap = sel.closest(".almacen-only-filter");
    if (wrap) wrap.style.display = isAlmacen ? "" : "none";
    if (isAlmacen) {
      sel.innerHTML = '<option value="__ALL__" selected>Todos</option><option value="BASE ROS">BASE ROS</option><option value="BASE SJ">BASE SJ</option>';
      const hint = document.getElementById("cumpl_baseAlmacenHint");
      if (hint) hint.textContent = "Filtrar por BASE ROS / BASE SJ";
    }
  }

  function renderComprasExtraFilters() { if (OPERADOR_COL) { fillSelect("cumpl_operadorSelect", uniqSorted(data.map(r => r[OPERADOR_COL])), "Todos"); } if (PROVEEDOR_COL) { fillSelect("cumpl_proveedorSelect", uniqSorted(data.map(r => r[PROVEEDOR_COL])), "Todos"); } if (SOLO_ABAST_COL) { fillSelect("cumpl_soloAbastSelect", ["Abastecimiento", "Equipos"], "Todos"); }
  }

  function renderClasif2(rowsBase) {
    const hint = document.getElementById("cumpl_clasif2Hint");
    if (!CLASIF2_COL) {
      if (hint) hint.textContent = "Columna: (no encontrada)";
      const sel = document.getElementById("cumpl_clasif2Select");
      if (sel) { sel.disabled = true; sel.innerHTML = `<option value="">Todos</option>`; }
      return;
    }
    if (hint) hint.textContent = `Columna: ${CLASIF2_COL}`;
    const vals = uniqSorted(rowsBase.map(r => clean(r[CLASIF2_COL])));
    const sel = document.getElementById("cumpl_clasif2Select");
    if (sel) sel.disabled = false;
    fillSelect("cumpl_clasif2Select", vals, "Todos");
  }

  function getCheckedClasif2() {
    return getSelValues("cumpl_clasif2Select");
  }

  function renderGcoc(rowsBase) {
    const hint = document.getElementById("cumpl_gcocHint");
    if (!GCOC_COL) {
      if (hint) hint.textContent = "Columna: (no encontrada)";
      const sel = document.getElementById("cumpl_gcocSelect");
      if (sel) { sel.disabled = true; sel.innerHTML = `<option value="">Todos</option>`; }
      return;
    }
    if (hint) hint.textContent = `Columna: ${GCOC_COL}`;
    const vals = uniqSorted(rowsBase.map(r => r[GCOC_COL]));
    const sel = document.getElementById("cumpl_gcocSelect");
    if (sel) sel.disabled = false;
    fillSelect("cumpl_gcocSelect", vals, "Todos");
  }

  function isSedeSector() {
    const sec = (currentSector || window.currentAppSector || "").toLowerCase();
    return sec === "sede" || sec.startsWith("sede_");
  }

  function buildMesSelect(rows) {
    const sel = document.getElementById("cumpl_mesSelect");
    if (!sel) return [];

    const months = [...new Set(rows.map(getMonthKeyFromRow).filter(Boolean))].sort();
    const prevSet = new Set([...sel.selectedOptions].map(o => o.value));

    sel.innerHTML = "";

    const optAll = document.createElement("option");
    optAll.value = "__ALL__";
    optAll.textContent = "Todos";
    sel.appendChild(optAll);

    for (const m of months) {
      const o = document.createElement("option");
      o.value = m;
      o.textContent = m;
      sel.appendChild(o);
    }

    const isSede = isSedeSector();
    const defaultSedeMonth = window.MES_POR_DEFECTO_SEDE || "2026-10";
    const prevValid = [...prevSet].filter(v => v && v !== "__ALL__" && months.includes(v));

    if (isSede && !prevSet.has("__ALL__")) {
      // En SEDE, el filtro Mes de Entrega queda fijo en el mes vigente (Octubre)
      const targetMonth = (prevValid.length > 0 && prevValid[0])
        ? prevValid[0]
        : (months.includes(defaultSedeMonth) ? defaultSedeMonth : (months.length > 0 ? months[months.length - 1] : null));
      if (targetMonth) {
        const optTarget = [...sel.options].find(o => o.value === targetMonth);
        if (optTarget) {
          [...sel.options].forEach(o => o.selected = false);
          optTarget.selected = true;
        } else {
          optAll.selected = true;
        }
      } else {
        optAll.selected = true;
      }
    } else if (prevValid.length) {
      [...sel.options].forEach(o => { if (prevSet.has(o.value)) o.selected = true; });
    } else if (prevSet.has("__ALL__")) {
      optAll.selected = true;
    } else {
      const explicitMonth = window.MES_POR_DEFECTO;
      const last = (explicitMonth && months.includes(explicitMonth)) ? explicitMonth : (months.length > 0 ? months[months.length - 1] : null);
      if (last) {
        const optLast = [...sel.options].find(o => o.value === last);
        if (optLast) optLast.selected = true;
      } else {
        optAll.selected = true;
      }
    }

    enforceAllOption(sel);

    const hint = document.getElementById("cumpl_mesHint");
    if (hint) {
      const label = selLabel("cumpl_mesSelect");
      hint.textContent = label === "Todos" ? "Mes seleccionado: Todos" : `Mes seleccionado: ${label}`;
    }

    updateMesTitleFromSelect();

    return months;
  }

  /* ============================
     KPI CALCS 100% ESTRICTOS
  ============================ */
  function calcTotals(rows) {
    let at = 0, ft = 0, no = 0;
    for (const r of rows) {
      at += toNumber(r[AT_COL]);
      ft += toNumber(r[FT_COL]);
      no += toNumber(r[NO_COL]);
    }
    let total = at + ft + no;
    return { at, ft, no, total };
  }

  function calcMonthTotals(rows, month) {
    let at = 0, ft = 0, no = 0;

    for (const r of rows) {
      if (getMonthKeyFromRow(r) !== month) continue;
      at += toNumber(r[AT_COL]);
      ft += toNumber(r[FT_COL]);
      no += toNumber(r[NO_COL]);
    }

    let total = at + ft + no;

    const pctAT = total ? at / total : NaN;
    const pctFT = total ? ft / total : NaN;
    const pctNO = total ? no / total : NaN;

    return { at, ft, no, total, pctAT, pctFT, pctNO };
  }

  /* ============================
     KPIs UI
  ============================ */
  function updateKPIsGeneral(rows) {
    const t = calcTotals(rows);
    const pctAT = t.total ? t.at / t.total : NaN;
    const pctFT = t.total ? t.ft / t.total : NaN;
    const pctNO = t.total ? t.no / t.total : NaN;

    setText("cumpl_kpiTotal", fmtInt(t.total));

    setText("cumpl_kpiATpct", fmtPct01(pctAT));
    setText("cumpl_kpiATqty", `Cant: ${fmtInt(t.at)}`);
    const elAT = document.getElementById("cumpl_kpiATpct");
    if (elAT) elAT.style.setProperty("color", isCumplOk01(pctAT) ? "#16a34a" : "#ef4444", "important");

    const avgG = avgDelay(rows);
    setText("cumpl_kpiDemoraAvg", isNaN(avgG) ? "-" : (Math.round(avgG) + " d"));
    const elDemG = document.getElementById("cumpl_kpiDemoraAvg");
    if (elDemG) elDemG.style.setProperty("color", (!isNaN(avgG) && avgG > 7) ? "#ef4444" : "#16a34a", "important");

    setText("cumpl_kpiFTpct", fmtPct01(pctFT));
    setText("cumpl_kpiFTqty", `Cant: ${fmtInt(t.ft)}`);

    setText("cumpl_kpiNOpct", fmtPct01(pctNO));
    setText("cumpl_kpiNOqty", `Cant: ${fmtInt(t.no)}`);
  }

    function updateKPIsMonthly(rows, months) {
    const ms = getSelValues("cumpl_mesSelect");
    if (!ms.length) {
      const t = calcTotals(rows);
      const pctAT = t.total ? t.at / t.total : NaN;
      const pctFT = t.total ? t.ft / t.total : NaN;
      const pctNO = t.total ? t.no / t.total : NaN;

      setText("cumpl_kpiTotalMes", fmtInt(t.total));

      setText("cumpl_kpiATmes", fmtPct01(pctAT));
      const elATmes = document.getElementById("cumpl_kpiATmes");
      if (elATmes) elATmes.style.setProperty("color", isCumplOk01(pctAT) ? "#16a34a" : "#ef4444", "important");

      setText("cumpl_kpiFTmes", fmtPct01(pctFT));
      setText("cumpl_kpiNOmes", fmtPct01(pctNO));

      const avgM = avgDelay(rows);
      setText("cumpl_kpiDemoraMes", isNaN(avgM) ? "-" : (Math.round(avgM) + " d"));
      const elDemM = document.getElementById("cumpl_kpiDemoraMes");
      if (elDemM) elDemM.style.setProperty("color", (!isNaN(avgM) && avgM > 7) ? "#ef4444" : "#16a34a", "important");

      const atSub = document.getElementById("cumpl_kpiATmesSub");
      const ftSub = document.getElementById("cumpl_kpiFTmesSub");
      const noSub = document.getElementById("cumpl_kpiNOmesSub");

      if (atSub) setDelta(atSub, `Cant: ${fmtInt(t.at)}`, "delta-neutral");
      if (ftSub) setDelta(ftSub, `Cant: ${fmtInt(t.ft)}`, "delta-neutral");
      if (noSub) setDelta(noSub, `Cant: ${fmtInt(t.no)}`, "delta-neutral");
      return;
    }

    // Si hay meses seleccionados, calculamos la sumatoria de todos los meses seleccionados
    let at = 0, ft = 0, no = 0;
    const setMeses = new Set(ms);
    const selectedRows = rows.filter(r => setMeses.has(getMonthKeyFromRow(r)));

    for (const r of selectedRows) {
      at += toNumber(r[AT_COL]);
      ft += toNumber(r[FT_COL]);
      no += toNumber(r[NO_COL]);
    }
    const total = at + ft + no;
    const pctAT = total ? at / total : NaN;
    const pctFT = total ? ft / total : NaN;
    const pctNO = total ? no / total : NaN;

    setText("cumpl_kpiTotalMes", fmtInt(total));

    setText("cumpl_kpiATmes", fmtPct01(pctAT));
    const elATmes = document.getElementById("cumpl_kpiATmes");
    if (elATmes) elATmes.style.setProperty("color", isCumplOk01(pctAT) ? "#16a34a" : "#ef4444", "important");

    setText("cumpl_kpiFTmes", fmtPct01(pctFT));
    setText("cumpl_kpiNOmes", fmtPct01(pctNO));

    const avgM = avgDelay(selectedRows);
    setText("cumpl_kpiDemoraMes", isNaN(avgM) ? "-" : (Math.round(avgM) + " d"));
    const elDemM = document.getElementById("cumpl_kpiDemoraMes");
    if (elDemM) elDemM.style.setProperty("color", (!isNaN(avgM) && avgM > 7) ? "#ef4444" : "#16a34a", "important");

    const atSub = document.getElementById("cumpl_kpiATmesSub");
    const ftSub = document.getElementById("cumpl_kpiFTmesSub");
    const noSub = document.getElementById("cumpl_kpiNOmesSub");

    // Si se seleccionó solo un mes, podemos intentar calcular el delta vs mes anterior
    if (ms.length === 1) {
      const mes = ms[0];
      const idx = months.indexOf(mes);
      const prevMes = idx > 0 ? months[idx - 1] : null;
      const prev = prevMes ? calcMonthTotals(rows, prevMes) : null;

      if (prev) {
        const dAT = deltaInfo(pctAT, prev.pctAT);
        const dFT = deltaInfo(pctFT, prev.pctFT);
        const dNO = deltaInfo(pctNO, prev.pctNO);

        let clsAT = "delta-good"; if (dAT.diff < 0) clsAT = "delta-bad";
        let clsFT = "delta-bad"; if (dFT.diff < 0) clsFT = "delta-good";
        let clsNO = "delta-good"; if (dNO.diff > 0) clsNO = "delta-bad";

        setDelta(atSub, dAT.text ? `Cant: ${fmtInt(at)} · ${dAT.text}` : `Cant: ${fmtInt(at)}`, clsAT);
        setDelta(ftSub, dFT.text ? `Cant: ${fmtInt(ft)} · ${dFT.text}` : `Cant: ${fmtInt(ft)}`, clsFT);
        setDelta(noSub, `Cant: ${fmtInt(no)}`, "delta-neutral");
        return;
      }
    }

    setDelta(atSub, `Cant: ${fmtInt(at)}`, "delta-neutral");
    setDelta(ftSub, `Cant: ${fmtInt(ft)}`, "delta-neutral");
    setDelta(noSub, `Cant: ${fmtInt(no)}`, "delta-neutral");
  }
  
  /* ============================
     CHART DEFAULTS (ECharts)
  ============================ */
  function applyChartDefaults() {}

  /* ============================
     CHART 1: 100% stacked bar + línea ESTRICTO
  ============================ */
  function buildChartMes(rows) {
    const agg = new Map();
    const monthsSet = new Set();

    for (const r of rows) {
      const d = parseDateAny(r[FECHA_COL]);
      if (!d) continue;

      const mk = monthKey(d);
      monthsSet.add(mk);

      if (!agg.has(mk)) agg.set(mk, { at: 0, ft: 0, no: 0, comp: 0, demSum: 0, demCnt: 0 });
      const c = agg.get(mk);

      let rAt = toNumber(r[AT_COL]);
      let rFt = toNumber(r[FT_COL]);
      let rNo = toNumber(r[NO_COL]);

      c.at += rAt;
      c.ft += rFt;
      c.no += rNo;
      c.comp += toNumber(r["COMPROMETIDOS"]) || (rAt + rFt + rNo);

      const dem = toNumAny(r[DEMORA_COL]);
      if (!isNaN(dem)) { c.demSum += dem; c.demCnt += 1; }
    }

    const months = [...monthsSet].sort().filter(m => !hiddenChartMonths.has(m));
    const qAT = months.map(m => agg.get(m)?.at ?? 0);
    const qFT = months.map(m => agg.get(m)?.ft ?? 0);
    const qNO = months.map(m => agg.get(m)?.no ?? 0);

    const pAT = qAT.map((v, i) => { const t = qAT[i] + qFT[i] + qNO[i]; return t ? (v / t) * 100 : 0; });
    const pFT = qFT.map((v, i) => { const t = qAT[i] + qFT[i] + qNO[i]; return t ? (v / t) * 100 : 0; });
    const pNO = qNO.map((v, i) => { const t = qAT[i] + qFT[i] + qNO[i]; return t ? (v / t) * 100 : 0; });

    const avgDem = months.map(m => {
      const c = agg.get(m);
      return (c && c.demCnt) ? (c.demSum / c.demCnt) : null;
    });

    const pAT_acum = [];
    let sumaEntregadosATAcum = 0;
    let sumaComprometidosAcum = 0;

    for (let i = 0; i < months.length; i++) {
      const c = agg.get(months[i]);
      sumaEntregadosATAcum += (c?.at ?? 0);
      sumaComprometidosAcum += (c?.comp ?? 0);
      const pctAcum = sumaComprometidosAcum ? (sumaEntregadosATAcum / sumaComprometidosAcum) * 100 : 0;
      pAT_acum.push(pctAcum);
    }

    const el = document.getElementById("cumpl_chartMes");
    if (!el || !window.echarts) return;

    if (!chartMes) chartMes = echarts.init(el, null, { renderer: "canvas" });

    if (months.length === 0) {
      chartMes.clear();
      chartMes.setOption({
        title: {
          show: true,
          text: "No hay meses seleccionados para mostrar",
          left: "center",
          top: "middle",
          textStyle: { color: "#64748b", fontSize: 13, fontWeight: "normal" }
        },
        xAxis: { show: false, type: "category", data: [] },
        yAxis: { show: false, type: "value" },
        series: []
      }, true);
      return;
    }

    const lineSegments = [];

    function getTargetCumpl(ym) {
      if (currentSector === "compras") return 75;
      const ano = parseInt(ym.substring(0, 4), 10);
      return (ano >= 2026) ? 78 : 75;
    }

    if (months.length === 1) {
      const hActual = getTargetCumpl(months[0]);
      lineSegments.push({
        yAxis: hActual,
        label: {
          show: true,
          formatter: `Obj ${hActual}%`,
          fontWeight: 800,
          fontSize: 11,
          position: "end",
          backgroundColor: '#374151',
          color: '#fff',
          padding: [4, 6],
          borderRadius: 4
        }
      });
    } else {
      for (let i = 0; i < months.length - 1; i++) {
        const hActual = getTargetCumpl(months[i]);
        
        const isLastSegment = (i === months.length - 2);

        const hSig = getTargetCumpl(months[i + 1]);

        const showLabelOnHorizontal = isLastSegment && (hActual === hSig);

        lineSegments.push([
          { 
            xAxis: i, 
            yAxis: hActual, 
            label: showLabelOnHorizontal ? {
              show: true,
              formatter: `Obj ${hSig}%`,
              fontWeight: 800,
              fontSize: 11,
              position: "end",
              offset: [35, 0],
              backgroundColor: '#374151',
              color: '#fff',
              padding: [4, 6],
              borderRadius: 4
            } : { show: false }
          },
          { 
            xAxis: i + 1, 
            yAxis: hActual
          }
        ]);

        if (hActual !== hSig) {
          const showLabelOnVertical = isLastSegment;
          
          lineSegments.push([
            { 
              xAxis: i + 1, 
              yAxis: hActual, 
              label: showLabelOnVertical ? {
                show: true,
                formatter: `Obj ${hSig}%`,
                fontWeight: 800,
                fontSize: 11,
                position: "end",
                offset: [35, 0],
                backgroundColor: '#374151',
                color: '#fff',
                padding: [4, 6],
                borderRadius: 4
              } : { show: false }
            },
            { 
              xAxis: i + 1, 
              yAxis: hSig
            }
          ]);
        }
      }
    }

    const option = {
      title: { show: false },
      animation: true,
      animationDuration: 800,
      animationDurationUpdate: 600,
      animationEasing: "cubicOut",
      animationEasingUpdate: "cubicOut",
      grid: { left: 56, right: 70, top: 55, bottom: 62 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        confine: true,
        backgroundColor: "transparent",
        borderColor: "transparent",
        shadowColor: "transparent",
        shadowBlur: 0,
        borderWidth: 0,
        padding: 0,
        formatter: (params) => {
          const axis = params?.[0]?.axisValue ?? "";
          const byName = Object.fromEntries(params.map(p => [p.seriesName, p]));
          const at = byName["Entregados AT"];
          const ft = byName["Entregados FT"];
          const ne = byName["No entregados"];
          const acum = byName["%AT Acumulado"];
          const dem = byName["Promedio días de demora"];

          let html = `
            <div style="font-family: var(--font-body), sans-serif; padding: 10px 14px; min-width: 190px; background: #ffffff; border-radius: 8px; box-shadow: var(--shadow-xl); border: 1.5px solid var(--border-light); color: var(--text-main);">
              <div style="font-family: var(--font-main), sans-serif; font-weight: 800; font-size: 0.9rem; margin-bottom: 8px; border-bottom: 1.5px solid var(--border-light); padding-bottom: 6px; color: var(--text-main); letter-spacing: 0.02em;">
                📅 ${axis}
              </div>
              <div style="display: flex; flex-direction: column; gap: 6px;">
          `;

          if (at) {
            html += `
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; gap: 15px;">
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text-muted);">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #10b981;"></span>
                  A Tiempo
                </span>
                <span style="font-weight: 800; color: var(--text-main);">${fmtInt(qAT[at.dataIndex])} <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 500;">(${_fmtNum1(at.value)}%)</span></span>
              </div>
            `;
          }
          if (ft) {
            html += `
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; gap: 15px;">
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text-muted);">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #f59e0b;"></span>
                  Fuera Tiempo
                </span>
                <span style="font-weight: 800; color: var(--text-main);">${fmtInt(qFT[ft.dataIndex])} <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 500;">(${_fmtNum1(ft.value)}%)</span></span>
              </div>
            `;
          }
          if (ne) {
            html += `
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; gap: 15px;">
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text-muted);">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #ef4444;"></span>
                  No Entregados
                </span>
                <span style="font-weight: 800; color: #ef4444;">${fmtInt(qNO[ne.dataIndex])} <span style="font-size: 0.75rem; color: #ef4444; font-weight: 600;">(${_fmtNum1(ne.value)}%)</span></span>
              </div>
            `;
          }
          if (acum) {
            html += `
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; border-top: 1.5px solid var(--border-light); padding-top: 6px; margin-top: 2px; gap: 15px;">
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text-muted);">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #7c3aed;"></span>
                  % AT Acum.
                </span>
                <span style="font-weight: 800; color: #7c3aed;">${_fmtNum1(acum.value)}%</span>
              </div>
            `;
          }
          if (dem && dem.value != null && !isNaN(dem.value)) {
            html += `
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; border-top: 1.5px solid var(--border-light); padding-top: 6px; margin-top: 2px; gap: 15px;">
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text-muted);">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #3b82f6;"></span>
                  Demora Prom.
                </span>
                <span style="font-weight: 800; color: #2563eb;">${Math.round(dem.value)} días</span>
              </div>
            `;
          }

          html += `
              </div>
            </div>
          `;
          return html;
        }
      },
      legend: {
        bottom: 12,
        left: "center",
        itemWidth: 14,
        itemHeight: 10,
        textStyle: { fontWeight: 800 }
      },
      xAxis: {
        type: "category",
        data: months,
        axisTick: { alignWithLabel: true },
        axisLabel: {
          interval: 0,
          rotate: 0,
          fontSize: 10,
          fontWeight: 700
        }
      },
      yAxis: [
        {
          type: "value",
          min: 0,
          max: 100,
          axisLabel: { formatter: "{value}%" },
          splitLine: { lineStyle: { color: "rgba(15,23,42,0.10)" } }
        },
        {
          type: "value",
          name: "Días de demora",
          nameTextStyle: { padding: [0, 0, 15, 0] },
          position: "right",
          axisLabel: { fontWeight: 700 },
          splitLine: { show: false },
          boundaryGap: [0, '25%']
        }
      ],
      series: [
        {
          name: "Entregados AT",
          type: "bar",
          stack: "pct",
          data: pAT.map(v => {
            const val = +(+v).toFixed(4);
            const target = (currentSector === "compras") ? 75 : 78;
            if (Math.round(val) < target) {
              return {
                value: val,
                itemStyle: {
                  borderColor: '#dc2626',
                  borderWidth: 2,
                  borderType: 'solid',
                  borderRadius: [6, 6, 0, 0]
                }
              };
            }
            return val;
          }),
          barMaxWidth: 52,
          itemStyle: {
            color: {
              type: "linear",
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: "#10b981" },
                { offset: 1, color: "#047857" }
              ]
            },
            borderRadius: [6, 6, 0, 0]
          },
          label: {
            show: true,
            position: "insideBottom", 
            distance: 10,
            fontWeight: 900,
            fontSize: 11,
            lineHeight: 12,
            formatter: (p) => {
              const i = p.dataIndex;
              const pct = +p.value || 0;
              const q = (qAT)[i] || 0;
              if (!q) return "";
              if (pct < 6) return "";
              const pctRound = Math.round(pct);
              const target = (currentSector === "compras") ? 75 : 78;
              if (pctRound < target) return `{warn|${fmtInt(q)}\n⚠ (${pctRound}%)}`;
              return `${fmtInt(q)}\n(${pctRound}%)`;
            },
            rich: {
              warn: {
                fontWeight: 950,
                color: "#7f1d1d",
                backgroundColor: "rgba(254, 202, 202, 0.9)",
                borderColor: "#b91c1c",
                borderWidth: 1.5,
                borderRadius: 4,
                padding: [2, 4],
                fontSize: 11,
                lineHeight: 14,
                align: 'center'
              }
            },
            color: "#ffffff",
            backgroundColor: "rgba(0,0,0,0.15)",
            borderRadius: 4,
            padding: [2, 4]
          },
          labelLayout: { hideOverlap: true },
          emphasis: { disabled: true },
          markLine: {
            silent: true,
            symbol: ["none", "none"],
            lineStyle: { type: "dashed", width: 2, color: "#374151" },
            clip: false,
            data: lineSegments
          },
          z: 1,
          zlevel: 0
        },
        {
          name: "Entregados FT",
          type: "bar",
          stack: "pct",
          data: pFT.map(v => +(+v).toFixed(4)),
          barMaxWidth: 52,
          itemStyle: {
            color: {
              type: "linear",
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: "#f59e0b" },
                { offset: 1, color: "#d97706" }
              ]
            }
          },
          label: {
            show: true,
            position: "insideTop", 
            distance: 4,
            color: "#111",
            fontWeight: 950,
            fontSize: 11,
            lineHeight: 12,
            formatter: (p) => {
              const i = p.dataIndex;
              const pct = +p.data || 0;
              const q = (qFT)[i] || 0;
              if (!q) return "";
              if (pct < 8) return ""; 
              return `${fmtInt(q)}\n(${Math.round(pct)}%)`;
            }
          },
          labelLayout: { hideOverlap: true },
          emphasis: { disabled: true },
          z: 1,
          zlevel: 0
        },
        {
          name: "No entregados",
          type: "bar",
          stack: "pct",
          data: pNO.map(v => +(+v).toFixed(4)),
          barMaxWidth: 52,
          itemStyle: {
            color: {
              type: "linear",
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: "#f87171" },
                { offset: 1, color: "#ef4444" }
              ]
            }
          },
          label: {
            show: true,
            position: "top", 
            distance: 2,
            color: "#fff",
            fontWeight: 900,
            fontSize: 11,
            lineHeight: 12,
            backgroundColor: "rgba(239, 68, 68, 0.9)", 
            padding: [2, 4],
            borderRadius: 3,
            formatter: (p) => {
              const i = p.dataIndex;
              const pct = +p.data || 0;
              const q = (qNO)[i] || 0;
              if (!q) return "";
              return `${fmtInt(q)} (${Math.round(pct)}%)`;
            }
          },
          labelLayout: { hideOverlap: false },
          emphasis: { disabled: true },
          z: 1,
          zlevel: 0
        },
        {
          name: "%AT Acumulado",
          type: "line",
          data: pAT_acum.map(v => +(+v).toFixed(2)),
          showSymbol: true,         
          symbol: "circle",         
          symbolSize: 7,            
          showAllSymbol: true,      
          lineStyle: { 
            width: 3.5,         
            type: "solid",      
            color: "#7c3aed"    
          },
          itemStyle: { color: "#7c3aed", borderColor: "#fff", borderWidth: 2 },
          label: {
            show: true,             
            position: "bottom",   
            distance: 6,          
            formatter: (p) => {
              const val = +p.data;
              if (val == null || isNaN(val)) return "";
              return val.toFixed(2).replace(".", ",") + "%";
            },
            backgroundColor: "rgba(255, 255, 255, 0.85)", 
            padding: [2, 4],                             
            borderRadius: 3,                             
            borderColor: "rgba(124, 58, 237, 0.25)",      
            borderWidth: 1,
            textStyle: { fontWeight: 850, color: "#6d28d9", fontSize: 10 }
          },
          emphasis: {
            disabled: false,
            scale: false, 
            label: {
              show: true, 
              position: "bottom",
              formatter: (p) => {
                const val = +p.data;
                if (val == null || isNaN(val)) return "";
                return val.toFixed(2).replace(".", ",") + "%";
              },
              textStyle: { fontWeight: 850, color: "#6d28d9", fontSize: 10 }
            }
          },
          z: 6
        },
        {
          name: "Promedio días de demora",
          type: "line",
          yAxisIndex: 1,
          data: avgDem,
          symbol: "circle",
          symbolSize: 7,          
          showSymbol: true,       
          connectNulls: true,
          lineStyle: { width: 3, color: COLORS.blue },
          itemStyle: { color: COLORS.blue, borderColor: "#fff", borderWidth: 2 },
          label: {
            show: true,
            position: "top",      
            distance: 8,
            backgroundColor: "rgba(255,255,255,0.85)", 
            padding: [2, 4],
            borderRadius: 4,
            fontWeight: 950,
            color: "#0b1220",
            formatter: (p) => (p.data == null || isNaN(p.data)) ? "" : `${Math.round(p.data)} d`
          },
          markLine: {
            silent: true,
            symbol: ["none", "none"],
            label: {
              show: true,
              formatter: "Lím 7 d",
              fontWeight: 800,
              fontSize: 11,
              position: "end",
              backgroundColor: '#374151',
              color: '#fff',
              padding: [4, 6],
              borderRadius: 4
            },
            lineStyle: { type: "dashed", width: 2, color: "#374151" },
            data: [{ yAxis: 7 }]
          },
          z: 10
        }
      ]
    };

    chartMes.setOption(option, true);
    if (!chartMesResizeBound) {
      chartMesResizeBound = true;
      window.addEventListener("resize", () => {
        const el = document.getElementById("cumpl_chartMes");
        if (el && el.clientWidth > 0 && chartMes) {
          chartMes.resize();
        }
      }, { passive: true });
    }
  }

  /* ============================
     CHART 2: Trend lines (ECharts) ESTRICTO
  ============================ */
  function buildChartTendencia(rows) {
    const agg = new Map();
    const monthsSet = new Set();

    for (const r of rows) {
      const d = parseDateAny(r[FECHA_COL]);
      if (!d) continue;
      const mk = monthKey(d);
      monthsSet.add(mk);

      if (!agg.has(mk)) agg.set(mk, { at: 0, ft: 0, no: 0, comp: 0 });
      const c = agg.get(mk);

      let rAt = toNumber(r[AT_COL]);
      let rFt = toNumber(r[FT_COL]);
      let rNo = toNumber(r[NO_COL]);

      c.at += rAt;
      c.ft += rFt;
      c.no += rNo;
      c.comp += toNumber(r["COMPROMETIDOS"]) || (rAt + rFt + rNo);
    }

    const months = [...monthsSet].sort().filter(m => !hiddenChartMonths.has(m));

    const pAT = months.map(m => {
      const c = agg.get(m); const t = (c?.at ?? 0) + (c?.ft ?? 0) + (c?.no ?? 0);
      return t ? ((c.at ?? 0) / t) * 100 : 0;
    });
    const pFT = months.map(m => {
      const c = agg.get(m); const t = (c?.at ?? 0) + (c?.ft ?? 0) + (c?.no ?? 0);
      return t ? ((c.ft ?? 0) / t) * 100 : 0;
    });

    const pAT_acum = [];
    let sumaEntregadosATAcum = 0;
    let sumaComprometidosAcum = 0;

    for (let i = 0; i < months.length; i++) {
      const c = agg.get(months[i]);
      sumaEntregadosATAcum += (c?.at ?? 0);
      sumaComprometidosAcum += (c?.comp ?? 0);
      const pctAcum = sumaComprometidosAcum ? (sumaEntregadosATAcum / sumaComprometidosAcum) * 100 : 0;
      pAT_acum.push(pctAcum);
    }

    const el = document.getElementById("cumpl_chartTendencia");
    if (!el || !window.echarts) return;
    if (!chartTendencia) chartTendencia = echarts.init(el, null, { renderer: "canvas" });

    if (months.length === 0) {
      chartTendencia.clear();
      chartTendencia.setOption({
        title: {
          show: true,
          text: "No hay meses seleccionados para mostrar",
          left: "center",
          top: "middle",
          textStyle: { color: "#64748b", fontSize: 13, fontWeight: "normal" }
        },
        xAxis: { show: false, type: "category", data: [] },
        yAxis: { show: false, type: "value" },
        series: []
      }, true);
      return;
    }

    const option = {
      title: { show: false },
      animation: true,
      animationDuration: 800,
      animationDurationUpdate: 600,
      animationEasing: "cubicOut",
      animationEasingUpdate: "cubicOut",
      grid: { left: 56, right: 18, top: 16, bottom: 62 },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "transparent",
        borderColor: "transparent",
        shadowColor: "transparent",
        shadowBlur: 0,
        borderWidth: 0,
        padding: 0,
        formatter: (params) => {
          const axis = params?.[0]?.axisValue ?? "";
          let html = `
            <div style="font-family: var(--font-body), sans-serif; padding: 10px 14px; min-width: 190px; background: #ffffff; border-radius: 8px; box-shadow: var(--shadow-xl); border: 1.5px solid var(--border-light); color: var(--text-main);">
              <div style="font-family: var(--font-main), sans-serif; font-weight: 800; font-size: 0.9rem; margin-bottom: 8px; border-bottom: 1.5px solid var(--border-light); padding-bottom: 6px; color: var(--text-main); letter-spacing: 0.02em;">
                📅 Tendencia: ${axis}
              </div>
              <div style="display: flex; flex-direction: column; gap: 6px;">
          `;
          for (const p of params) {
            const color = p.color || "#0d9488";
            html += `
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; gap: 15px;">
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text-muted);">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: ${color};"></span>
                  ${p.seriesName}
                </span>
                <span style="font-weight: 800; color: var(--text-main);">${_fmtNum1(p.data)}%</span>
              </div>
            `;
          }
          html += `
              </div>
            </div>
          `;
          return html;
        }
      },
      legend: {
        bottom: 12,
        left: "center",
        itemWidth: 14,
        itemHeight: 10,
        textStyle: { fontWeight: 800 }
      },
      xAxis: {
        type: "category",
        data: months,
        axisLabel: {
          interval: 0,
          rotate: 0,
          fontSize: 10,
          fontWeight: 700
        }
      },
      yAxis: {
        type: "value",
        min: 0,max: 100,
        axisLabel: { formatter: "{value}%" },
        splitLine: { lineStyle: { color: "rgba(15, 23, 42, 0.10)" } }
      },
      series: [
        {
          name: "A Tiempo %",
          type: "line",
          data: pAT.map(v => +(+v).toFixed(2)),
          symbolSize: 7,
          lineStyle: { width: 3, color: COLORS.green },
          itemStyle: { color: COLORS.green, borderColor: "#fff", borderWidth: 2 },
          label: {
            show: true,
            position: "top",
            formatter: (p) => {
              const v = +p.data || 0;
              const vRound1 = Math.round(v * 10) / 10;
              const target = (currentSector === "compras") ? 75 : 78;
              return (vRound1 < target) ? `{warn|⚠ ${_fmtPct(v)}}` : `{ok|${_fmtPct(v)}}`;
            },
            rich: {
              ok: { fontWeight: 900, color: COLORS.green },
              warn: { fontWeight: 950, color: "#7f1d1d", backgroundColor: "rgba(239,68,68,0.18)", borderColor: "#ef4444", borderWidth: 1, borderRadius: 4, padding: [2, 4] }
            }
          },
          zlevel: 5, z: 5
        },
        {
          name: "Fuera Tiempo %",
          type: "line",
          data: pFT.map(v => +(+v).toFixed(2)),
          symbolSize: 7,
          lineStyle: { width: 3, color: COLORS.amber },
          itemStyle: { color: COLORS.amber, borderColor: "#fff", borderWidth: 2 },
          label: { show: true, position: "top", fontWeight: 900, formatter: (p) => _fmtPct(p.data) },
          zlevel: 5, z: 5
        },
        {
          name: "%AT Acumulado",
          type: "line",
          data: pAT_acum.map(v => +(+v).toFixed(2)),
          symbolSize: 7,
          lineStyle: { width: 3.5, color: COLORS.purple },
          itemStyle: { color: COLORS.purple, borderColor: "#fff", borderWidth: 2 },
          label: {
            show: true,
            position: "bottom",
            distance: 6,
            formatter: (p) => _fmtPct(p.data),
            backgroundColor: "rgba(255, 255, 255, 0.9)",
            padding: [2, 4],
            borderRadius: 3,
            borderColor: "rgba(124, 58, 237, 0.3)",
            borderWidth: 1,
            color: "#6d28d9",
            fontWeight: 900
          },
          zlevel: 6, z: 6
        }
      ]
    };

    chartTendencia.setOption(option, true);
    if (!chartTendenciaResizeBound) {
      chartTendenciaResizeBound = true;
      window.addEventListener("resize", () => {
        const el = document.getElementById("cumpl_chartTendencia");
        if (el && el.clientWidth > 0 && chartTendencia) {
          chartTendencia.resize();
        }
      }, { passive: true });
    }
  }

  /* ============================
     DOWNLOAD: NO ENTREGADOS
  ============================ */
  function escapeCSV(v) {
    const s = (v ?? "").toString();
    if (/[;"\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  async function downloadExcel(filename, rows, cols, sheetName = "No Entregados") {
    const excelFilename = filename.replace(".csv", ".xlsx");
    await window.saveAsExcel(excelFilename, sheetName, cols, rows, cols);
  }

  function getNoEntregadosRows(rows) {
    return rows.filter(r => toNumber(r[NO_COL]) > 0);
  }

  function getCumplidosFTRows(rows) {
    return rows.filter(r => toNumber(r[FT_COL]) > 0);
  }

  function getIncompletosRows(rows) {
    return rows.filter(r => {
      const estado = clean(r["ESTADO ITEM"]).toUpperCase();
      return estado === "RESPONDIDO" || estado === "INCOMPLETO" || estado.includes("INCOMPLETO");
    });
  }

  function updateIncompletosCount() { const rowsFilt = filteredRowsNoMes();
    // rowsFilt calculated without month filter above
    const count = getIncompletosRows(rowsFilt).length;
    setText("cumpl_countIncompletos", fmtInt(count));
  }

  function clearAllFilters() {
    const selects = ["cumpl_clienteSelect", "cumpl_operadorSelect", "cumpl_clasif2Select", "cumpl_gcocSelect", "cumpl_mesSelect", "centroSelect", "cumpl_proveedorSelect", "cumpl_soloAbastSelect", "cumpl_baseAlmacenSelect"];
    const isSede = isSedeSector();
    const defaultSedeMonth = window.MES_POR_DEFECTO_SEDE || "2026-10";

    selects.forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      if (id === "cumpl_mesSelect" && isSede) {
        const optOct = [...sel.options].find(o => o.value === defaultSedeMonth);
        if (optOct) {
          [...sel.options].forEach(o => o.selected = false);
          optOct.selected = true;
        } else {
          [...sel.options].forEach((opt, idx) => {
            opt.selected = (idx === 0 || opt.value === "__ALL__" || opt.value === "");
          });
        }
      } else {
        [...sel.options].forEach((opt, idx) => {
          opt.selected = (idx === 0 || opt.value === "__ALL__" || opt.value === "");
        });
      }
      enforceAllOption(sel);
    });

    hiddenChartMonths.clear();

    useFinalColumns = false;
    syncMetricColsFromHeaders(headers);
    const btnAlt = document.getElementById("cumpl_btnAlternativo");
    if (btnAlt) {
      btnAlt.textContent = "Medir cumplimiento arriba";
      btnAlt.classList.remove("btn-active");
    }

    updateMesTitleFromSelect();
    applyAll();
    if (typeof window.syncAllStMultiSelects === "function") window.syncAllStMultiSelects();
  }

  /* ============================
     CHART MONTHS FILTER (Solo icono sin nombre)
  ============================ */
  function updateChartMonthsFilter(rows) {
    const allMonths = [...new Set(rows.map(getMonthKeyFromRow).filter(Boolean))].sort();
    availableChartMonths = allMonths;

    const availSet = new Set(allMonths);
    for (const hm of hiddenChartMonths) {
      if (!availSet.has(hm)) {
        hiddenChartMonths.delete(hm);
      }
    }

    const listEl = document.getElementById("cumpl_filterMesesList");
    if (!listEl) return;

    listEl.innerHTML = "";

    allMonths.forEach(m => {
      const isVisible = !hiddenChartMonths.has(m);
      const label = document.createElement("label");
      label.className = "chart-month-item";

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.value = m;
      chk.checked = isVisible;

      chk.addEventListener("change", () => {
        if (chk.checked) {
          hiddenChartMonths.delete(m);
        } else {
          hiddenChartMonths.add(m);
        }
        onChartFilterChanged();
      });

      const span = document.createElement("span");
      span.textContent = m;

      label.appendChild(chk);
      label.appendChild(span);
      listEl.appendChild(label);
    });

    updateChartFilterUI();
  }

  function updateChartFilterUI() {
    const total = availableChartMonths.length;
    const hiddenCount = availableChartMonths.filter(m => hiddenChartMonths.has(m)).length;
    const visibleCount = total - hiddenCount;

    const summaryEl = document.getElementById("cumpl_filterMesesSummary");
    if (summaryEl) {
      summaryEl.textContent = hiddenCount > 0
        ? `${visibleCount} de ${total} visibles (${hiddenCount} oculto${hiddenCount > 1 ? "s" : ""})`
        : `Todos visibles (${total})`;
    }

    const badge = document.getElementById("cumpl_filterMesesBadge");
    const btn = document.getElementById("cumpl_btnFilterMeses");
    const btnReset = document.getElementById("cumpl_filterMesesReset");

    if (hiddenCount > 0) {
      if (badge) badge.style.display = "block";
      if (btn) btn.classList.add("is-filtered");
      if (btnReset) btnReset.style.display = "inline";
    } else {
      if (badge) badge.style.display = "none";
      if (btn) btn.classList.remove("is-filtered");
      if (btnReset) btnReset.style.display = "none";
    }
  }

  function onChartFilterChanged() {
    updateChartFilterUI();
    if (currentChartRows && currentChartRows.length) {
      buildChartMes(currentChartRows);
      buildChartTendencia(currentChartRows);
    }
  }

  function setupChartFilterEvents() {
    const btn = document.getElementById("cumpl_btnFilterMeses");
    const dropdown = document.getElementById("cumpl_filterMesesDropdown");
    if (!btn || !dropdown) return;

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isClosed = dropdown.style.display === "none" || !dropdown.style.display;
      dropdown.style.display = isClosed ? "block" : "none";
    });

    dropdown.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    document.addEventListener("click", (e) => {
      if (!btn.contains(e.target) && !dropdown.contains(e.target)) {
        dropdown.style.display = "none";
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        dropdown.style.display = "none";
      }
    });

    document.getElementById("cumpl_filterMesesSelectAll")?.addEventListener("click", () => {
      hiddenChartMonths.clear();
      const listEl = document.getElementById("cumpl_filterMesesList");
      if (listEl) {
        listEl.querySelectorAll('input[type="checkbox"]').forEach(c => c.checked = true);
      }
      onChartFilterChanged();
    });

    document.getElementById("cumpl_filterMesesInvert")?.addEventListener("click", () => {
      availableChartMonths.forEach(m => {
        if (hiddenChartMonths.has(m)) {
          hiddenChartMonths.delete(m);
        } else {
          hiddenChartMonths.add(m);
        }
      });
      const listEl = document.getElementById("cumpl_filterMesesList");
      if (listEl) {
        listEl.querySelectorAll('input[type="checkbox"]').forEach(c => {
          c.checked = !hiddenChartMonths.has(c.value);
        });
      }
      onChartFilterChanged();
    });

    document.getElementById("cumpl_filterMesesReset")?.addEventListener("click", () => {
      hiddenChartMonths.clear();
      const listEl = document.getElementById("cumpl_filterMesesList");
      if (listEl) {
        listEl.querySelectorAll('input[type="checkbox"]').forEach(c => c.checked = true);
      }
      onChartFilterChanged();
    });
  }

  /* ============================
     APPLY ALL CORREGIDO (Sin renderizadores repetitivos que rompen eventos)
  ============================ */
  function applyAll() {
    // Si Medición Arriba está activa, delegar directamente a su renderizador optimizado para evitar doble renderizado
    if (typeof window.isCumplArribaActive === "function" && window.isCumplArribaActive()) {
      if (typeof window.applyCumplArribaAll === "function") {
        window.applyCumplArribaAll();
      }
      return;
    }

    const rows = filteredRowsNoMes();
    const months = buildMesSelect(rows);

    // Filtrar para el acumulado: excluir el mes vigente y tomar los 12 meses anteriores
    const uniqueMonths = [...new Set(rows.map(getMonthKeyFromRow).filter(Boolean))].sort();
    if (uniqueMonths.length > 0) {
        uniqueMonths.pop();
    }
    const allowedMonths = new Set(uniqueMonths.slice(-12));
    const rowsAcumulado = rows.filter(r => allowedMonths.has(getMonthKeyFromRow(r)));

    updateKPIsGeneral(rowsAcumulado);
    updateKPIsMonthly(rows, months);

    currentChartRows = rows;
    updateChartMonthsFilter(rows);

    buildChartMes(rows);
    buildChartTendencia(rows);
    updateIncompletosCount();
  }

  window.reapplyCumplimientoAll = applyAll;

  /* ============================
     EXPOSE DEFERRED INITIALIZATION LIFE CYCLE HOOK
  =========================== */
  const sectorMemoryCache = {};
  window.cumplSectorCache = sectorMemoryCache;
  let uiEventsBound = false;

  function showLoader() {
    const loader = document.getElementById("cumpl_loader");
    if (loader) loader.style.display = "flex";
  }

  function hideLoader() {
    const loader = document.getElementById("cumpl_loader");
    if (loader) loader.style.display = "none";
  }

  function resetSelectSelectionsForSectorSwitch() {
    ["cumpl_clienteSelect", "cumpl_operadorSelect", "cumpl_clasif2Select", "cumpl_gcocSelect", "centroSelect", "cumpl_proveedorSelect", "cumpl_soloAbastSelect", "cumpl_baseAlmacenSelect"].forEach(id => {
      const sel = document.getElementById(id);
      if (sel) sel.innerHTML = '<option value="__ALL__" selected>Todos</option>';
    });
    const mesSel = document.getElementById("cumpl_mesSelect");
    if (mesSel) {
      const isSede = isSedeSector();
      const defMonth = isSede ? (window.MES_POR_DEFECTO_SEDE || "2026-10") : window.MES_POR_DEFECTO;
      if (defMonth) {
        mesSel.innerHTML = `<option value="${defMonth}" selected>${defMonth}</option>`;
      } else {
        mesSel.innerHTML = '<option value="__ALL__" selected>Todos</option>';
      }
    }
    hiddenChartMonths.clear();
  }

  function loadSectorData(sector) {
    currentSector = SECTOR_CSV_URLS[sector] ? sector : "abastecimiento";
    csvUrl = SECTOR_CSV_URLS[currentSector];

    if (sectorMemoryCache[currentSector]) {
      resetSelectSelectionsForSectorSwitch();
      initializeUIWithData(sectorMemoryCache[currentSector].headers, sectorMemoryCache[currentSector].data);
      hideLoader();
      if (typeof window.syncAllStMultiSelects === "function") window.syncAllStMultiSelects();
      return;
    }

    showLoader();
    const cacheKey = "processed_cumplimiento_" + currentSector + "_" + window.CACHE_BUSTER;

    if (window.getCachedData) {
      window.getCachedData(cacheKey).then(cached => {
        if (cached && cached.headers && cached.data) {
          sectorMemoryCache[currentSector] = cached;
          resetSelectSelectionsForSectorSwitch();
          initializeUIWithData(cached.headers, cached.data);
          hideLoader();
          if (typeof window.syncAllStMultiSelects === "function") window.syncAllStMultiSelects();
        } else {
          loadFromCsv(cacheKey);
        }
      }).catch(err => {
        console.warn("Cache load failed, falling back to CSV", err);
        loadFromCsv(cacheKey);
      });
    } else {
      loadFromCsv(cacheKey);
    }
  }

  function loadFromCsv(cacheKey, isFallback = false) {
    const encodedUrl = encodeURI(csvUrl) + "?t=" + window.CACHE_BUSTER;
    fetchWithCache(encodedUrl)
      .then(text => {
        if (!text || text.trim().startsWith("<") || text.length < 50) {
          if (!isFallback && currentSector === "abastecimiento") {
            console.warn("Ruta primaria no devolvió CSV válido, intentando ruta alternativa...");
            csvUrl = "data/CUMPLIMIENTO_OPTIMIZADO.csv";
            loadFromCsv(cacheKey, true);
            return;
          }
          showError("El CSV está vacío o no tiene filas.");
          return;
        }

        const m = parseDelimited(text, DELIM);
        if (!m.length || m.length < 2) {
          if (!isFallback && currentSector === "abastecimiento") {
            console.warn("Delimitador o formato no reconocido en ruta primaria, probando fallback...");
            csvUrl = "data/CUMPLIMIENTO_OPTIMIZADO.csv";
            loadFromCsv(cacheKey, true);
            return;
          }
          showError("El CSV está vacío o no tiene filas.");
          return;
        }

        const parsedHeaders = m[0].map(clean);

        const parsedData = m.slice(1).map(row => {
          const o = {};
          parsedHeaders.forEach((h, i) => (o[h] = clean(row[i])));
          return o;
        });

        sectorMemoryCache[currentSector] = { headers: parsedHeaders, data: parsedData };
        if (window.setCachedData && currentSector === "abastecimiento") {
          window.setCachedData(cacheKey, { headers: parsedHeaders, data: parsedData });
        }

        resetSelectSelectionsForSectorSwitch();
        initializeUIWithData(parsedHeaders, parsedData);
        if (typeof window.syncAllStMultiSelects === "function") window.syncAllStMultiSelects();
      })
      .catch(err => {
        if (!isFallback && currentSector === "abastecimiento") {
          console.warn("Error cargando CSV primario, intentando fallback...", err);
          csvUrl = "data/CUMPLIMIENTO_OPTIMIZADO.csv";
          loadFromCsv(cacheKey, true);
          return;
        }
        console.error(err);
        showError("Error cargando CSV: " + (err?.message || err));
      })
      .finally(() => {
        hideLoader();
      });
  }

  function initializeUIWithData(processedHeaders, processedData) {
      headers = processedHeaders;
      data = processedData;
      window.getCumplimientoData = () => data;
      window.getCumplimientoHeaders = () => headers;

      useFinalColumns = false;
      syncMetricColsFromHeaders(headers);

      CLIENT_COL = CLIENT_CANDIDATES.find(c => headers.includes(c));
      if (!CLIENT_COL) {
        showError("No encuentro columna CLIENTE. Probé: " + CLIENT_CANDIDATES.join(" / "));
        return;
      }

      CLASIF2_COL = CLASIF2_CANDIDATES.find(c => headers.includes(c)) || null;
      GCOC_COL = GCOC_CANDIDATES.find(c => headers.includes(c) && data.some(r => clean(r[c]) !== "")) || (headers.includes("GRUPO DE COMPRA") ? "GRUPO DE COMPRA" : null) || GCOC_CANDIDATES.find(c => headers.includes(c)) || null;
      CENTRO_COL = CENTRO_CANDIDATES.find(c => headers.includes(c)) || null; OPERADOR_COL = headers.includes("OPERADOR OC") ? "OPERADOR OC" : null; PROVEEDOR_COL = headers.includes("PROVEEDOR") ? "PROVEEDOR" : null; SOLO_ABAST_COL = headers.find(c => c === "SOLO COMPRAS ABASTECIMIENTO" || c === "SOLO COMPRAS ABAST") || null;

      setText("cumpl_clienteHint", `Columna cliente: ${CLIENT_COL}`);
      setText("cumpl_clasif2Hint", CLASIF2_COL ? `Columna: ${CLASIF2_COL}` : "Columna: (no encontrada)");
      setText("cumpl_gcocHint", GCOC_COL ? `Columna: ${GCOC_COL}` : "Columna: (no encontrada)");
      setText("centroHint", CENTRO_COL ? `Columna: ${CENTRO_COL}` : "Columna: (no encontrada)");

      renderClientes();
      renderCentros(); renderComprasExtraFilters(); renderAlmacenExtraFilters();
      const baseCliente = rowsByClienteBase();
      renderClasif2(baseCliente);
      renderGcoc(baseCliente);
      
      applyAll();
      try {
        window.dispatchEvent(new CustomEvent("cumplimientoDataReady", { detail: { headers, data } }));
      } catch (_) {}

      if (uiEventsBound) {
        setHTML("cumpl_msg", "");
        hideLoader();
        return;
      }
      uiEventsBound = true;

      setupChartFilterEvents();

        const btnAlt = document.getElementById("cumpl_btnAlternativo");
        if (btnAlt) {
          btnAlt.addEventListener("click", () => {
            useFinalColumns = !useFinalColumns;

            if (useFinalColumns) {
              AT_COL = "ENTREGADOS AT FINAL";
              FT_COL = "ENTREGADOS FT FINAL";
              NO_COL = "NO ENTREGADOS FINAL";
              btnAlt.textContent = "Volver a cumplimiento estándar";
              btnAlt.classList.add("btn-active");
            } else {
              AT_COL = "ENTREGADOS AT";
              FT_COL = "ENTREGADOS FT";
              NO_COL = "NO ENTREGADOS"; DEMORA_COL = "DIAS DE DEMORA";
              btnAlt.textContent = "Medir cumplimiento arriba";
              btnAlt.classList.remove("btn-active");
            }

            applyAll();
          });
        }

        document.getElementById("cumpl_clienteSelect")?.addEventListener("change", (e) => {
          enforceAllOption(e.target);
          const baseCliente = rowsByClienteBase();
          renderClasif2(baseCliente);
          renderGcoc(baseCliente);
          applyAll();
          if (typeof window.syncAllStMultiSelects === "function") window.syncAllStMultiSelects();
        });

        document.getElementById("cumpl_clasif2Select")?.addEventListener("change", (e) => {
          enforceAllOption(e.target);
          const baseCliente = rowsByClienteBase();
          renderGcoc(baseCliente);
          applyAll();
        });

        document.getElementById("cumpl_gcocSelect")?.addEventListener("change", (e) => {
          enforceAllOption(e.target);
          applyAll();
        });

        ["cumpl_operadorSelect", "cumpl_proveedorSelect", "cumpl_soloAbastSelect", "cumpl_baseAlmacenSelect"].forEach(id => { document.getElementById(id)?.addEventListener("change", (e) => { enforceAllOption(e.target); applyAll(); }); }); document.getElementById("centroSelect")?.addEventListener("change", (e) => {
          enforceAllOption(e.target);
          applyAll();
        });

        document.getElementById("cumpl_mesSelect")?.addEventListener("change", (e) => {
          enforceAllOption(e.target);
          updateMesTitleFromSelect();
          const rows = filteredRowsNoMes();
          const months = [...new Set(rows.map(getMonthKeyFromRow).filter(Boolean))].sort();
          updateKPIsMonthly(rows, months);
          updateIncompletosCount();
        });

        document.getElementById("cumpl_btnDownloadBase")?.addEventListener("click", () => {
          const rowsFilt = filteredRowsByAll();
          if (!rowsFilt.length) {
            alert("No hay datos para el filtro actual.");
            return;
          }
          const cols = headers.slice();
          const cliente = safeFilePart(selLabel("cumpl_clienteSelect"));
          const mes = safeFilePart(selLabel("cumpl_mesSelect"));
          downloadExcel(`BASE_COMPLETA_${cliente}_${mes}.csv`, rowsFilt, cols, "Base Completa");
        });

        document.getElementById("cumpl_btnDownloadFT")?.addEventListener("click", () => {
          const rowsFilt = filteredRowsByAll();
          const ftRows = getCumplidosFTRows(rowsFilt);

          if (!ftRows.length) {
            alert("No hay CUMPLIDOS FT para el filtro actual.");
            return;
          }

          const cols = headers.slice();

          const cliente = safeFilePart(selLabel("cumpl_clienteSelect"));
          const c2 = safeFilePart(selLabel("cumpl_clasif2Select"));
          const gc = safeFilePart(selLabel("cumpl_gcocSelect"));
          const centro = safeFilePart(selLabel("centroSelect"));
          const mes = safeFilePart(selLabel("cumpl_mesSelect"));

          const filename = `CUMPLIDOS_FT_${cliente}_${c2}_${gc}_${centro}_${mes}.csv`;
          downloadExcel(filename, ftRows, cols, "Cumplidos FT");
        });

        document.getElementById("cumpl_btnDownloadNO")?.addEventListener("click", () => {
          const rowsFilt = filteredRowsByAll();
          // rowsFilt calculated without month filter above
          const noRows = getNoEntregadosRows(rowsFilt);

          if (!noRows.length) {
            alert("No hay NO ENTREGADOS para el filtro actual.");
            return;
          }

          const cols = headers.slice();

          const cliente = safeFilePart(selLabel("cumpl_clienteSelect"));
          const c2 = "Todos"; 
          const gc = safeFilePart(selLabel("cumpl_gcocSelect"));
          const centro = safeFilePart(selLabel("centroSelect"));
          const mes = safeFilePart(selLabel("cumpl_mesSelect"));

          const filename = `NO_ENTREGADOS_${cliente}_${c2}_${gc}_${centro}_${mes}.csv`;
          downloadExcel(filename, noRows, cols, "No Entregados");
        });

        document.getElementById("cumpl_btnDownloadIncompletos")?.addEventListener("click", () => { const rowsFilt = filteredRowsNoMes(); const incRows = getIncompletosRows(rowsFilt);
          // rowsFilt calculated without month filter above
          // incRows calculated across all months above

          if (!incRows.length) {
            alert("No hay pedidos INCOMPLETOS para el filtro actual.");
            return;
          }

          const cols = headers.slice();

          const cliente = safeFilePart(selLabel("cumpl_clienteSelect"));
          const c2 = "Todos"; 
          const gc = safeFilePart(selLabel("cumpl_gcocSelect"));
          const centro = safeFilePart(selLabel("centroSelect"));
          const mes = safeFilePart(selLabel("cumpl_mesSelect"));

          const prefix = (currentSector && currentSector.startsWith("sede")) ? "SEDE_" : "";
          const filename = `${prefix}PEDIDOS_INCOMPLETOS_${cliente}_${c2}_${gc}_${centro}_${mes}.csv`;
          downloadExcel(filename, incRows, cols, "Incompletos");
        });

        document.getElementById("cumpl_btnClearFilters")?.addEventListener("click", () => {
          clearAllFilters();
        });

        setHTML("cumpl_msg", "");
        hideLoader();
  }

  window.initCumplimiento = function() {
    if (window.cumplimientoInitialized) return;
    window.cumplimientoInitialized = true;
    applyChartDefaults();
    setText("lastUpdate", (window.LAST_UPDATE || "").toString().trim() || "--/--/----");
    loadSectorData(window.currentAppSector || "abastecimiento");
  };

  window.setCumplimientoSector = function(sector) {
    window.currentAppSector = sector;
    if (typeof window.syncSectorLastUpdate === "function") {
      window.syncSectorLastUpdate(sector);
    }
    if (!window.cumplimientoInitialized) {
      window.initCumplimiento();
      return;
    }
    loadSectorData(sector);
  };


  window.resizeCumplimientoCharts = function() {
    const el1 = document.getElementById("cumpl_chartMes");
    if (el1 && el1.clientWidth > 0 && chartMes) {
      chartMes.resize();
    }
    const el2 = document.getElementById("cumpl_chartTendencia");
    if (el2 && el2.clientWidth > 0 && chartTendencia) {
      chartTendencia.resize();
    }
  };

})();



