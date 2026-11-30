/* ================================================================
   MÓDULO CALENDARIO DE TAREAS (Diaria | Semanal | Mensual)
   + Panel Multidía + Edición Rápida + Enlace a Edición Completa
   Compatible con datosApp / API_URL / Backend v32
================================================================ */

const calEstado = {
    vista: 'semanal',        // 'diaria' | 'semanal' | 'mensual'
    fechaFoco: _calHoyLocal(),
    busqueda: '',
    filtroTipo: '',
    filtroEquipo: '',
    filtroEstado: '',
    ordenPor: 'fecha',       // 'fecha' | 'tipo' | 'equipo' | 'estado'
    soloMultidiaPeriodo: true,
    inicializado: false,
    equipoOriginalModal: ''
};

let modalEdicionRapidaInst = null;

// --- HELPERS DE FECHAS LOCALES (Evita desfases por zona horaria UTC) ---
function _calHoyLocal() {
    const h = new Date();
    return new Date(h.getFullYear(), h.getMonth(), h.getDate());
}

function _calParseISO(isoStr) {
    const limpio = convertirAFechaInput(isoStr);
    if (!limpio) return null;
    const partes = limpio.split('-').map(Number);
    if (partes.length !== 3 || partes.some(isNaN)) return null;
    return new Date(partes[0], partes[1] - 1, partes[2]);
}

function _calAISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function _calSumarDias(dateObj, dias) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + dias);
}

function _calInicioSemanaLunes(dateObj) {
    const diaSem = dateObj.getDay(); // 0=Dom, 1=Lun...
    const diff = diaSem === 0 ? -6 : 1 - diaSem;
    return _calSumarDias(dateObj, diff);
}

function _calDuracionDias(isoIni, isoFin) {
    const d1 = _calParseISO(isoIni);
    const d2 = _calParseISO(isoFin || isoIni);
    if (!d1 || !d2) return 1;
    const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diff);
}

// --- HELPERS DE DICCIONARIOS ---
function _calNombreLugar(id) {
    return (datosApp.clientes || []).find(c => String(c.id) === String(id))?.nombre || id || "Sin lugar";
}
function _calNombreTipo(id) {
    return (datosApp.tipologias || []).find(t => String(t.id) === String(id))?.nombre || id || "Sin tipo";
}
function _calNombreEstado(id) {
    return (datosApp.estados || []).find(e => String(e.id) === String(id))?.nombre || id || "Sin estado";
}
function _calNombreEquipo(valorEq) {
    if (!valorEq) return "Sin equipo";
    const norm = String(valorEq).trim().toLowerCase();
    const obj = (datosApp.equipos || []).find(e =>
        String(e.id).trim().toLowerCase() === norm || String(e.nombre).trim().toLowerCase() === norm
    );
    return obj ? obj.nombre : valorEq;
}

function _calClaseColorEstado(idEstado) {
    const est = _calNombreEstado(idEstado).toLowerCase();
    if (est.includes("resuelto") || est.includes("cerrado") || est.includes("fin")) {
        return { card: "ev-ok", badge: "bg-success text-white" };
    }
    if (est.includes("pendiente") || est.includes("curso") || est.includes("proceso")) {
        return { card: "ev-warn", badge: "bg-warning text-dark" };
    }
    return { card: "ev-info", badge: "bg-info text-dark" };
}

// Resuelve equipo (Col L) y lista de usuarios cuya Col D (u.extra) coincide con ese equipo
function _calResolverEquipoYUsuarios(valorEquipo) {
    const norm = String(valorEquipo || "").trim().toLowerCase();
    const eqObj = (datosApp.equipos || []).find(e =>
        String(e.id).trim().toLowerCase() === norm || String(e.nombre).trim().toLowerCase() === norm
    );

    const posiblesClaves = new Set([norm]);
    if (eqObj) {
        posiblesClaves.add(String(eqObj.id || "").trim().toLowerCase());
        posiblesClaves.add(String(eqObj.nombre || "").trim().toLowerCase());
    }

    const usuariosEquipo = (datosApp.usuarios || []).filter(u =>
        posiblesClaves.has(String(u.extra || "").trim().toLowerCase())
    );

    // Mantiene el mismo formato que guarda Col D (u.extra) para total compatibilidad con v44
    let valorEquipoBD = valorEquipo;
    if (usuariosEquipo.length > 0 && usuariosEquipo[0].extra) {
        valorEquipoBD = usuariosEquipo[0].extra;
    } else if (eqObj) {
        valorEquipoBD = eqObj.id || eqObj.nombre;
    }

    return { eqObj, usuariosEquipo, valorEquipoBD };
}

// --- ACCESO Y CARGA DEL CALENDARIO ---
function abrirCalendarioActualizado() {
    cargarDatosDesdeAPI(false, "tareas").then(() => {
        inicializarControlesCalendario();
        renderizarCalendario();
        navegarA('calendario-section');
    });
}

function inicializarControlesCalendario() {
    // Poblar filtros de Tipología, Equipo y Estado
    const poblarSel = (id, lista, placeholder, usarNombreComoValor = false) => {
        const sel = document.getElementById(id);
        if (!sel) return;
        const valPrev = sel.value;
        sel.innerHTML = `<option value="">${placeholder}</option>`;
        (lista || []).forEach(item => {
            const opt = document.createElement("option");
            opt.value = usarNombreComoValor ? (item.nombre || item.id) : item.id;
            opt.text = item.nombre;
            sel.appendChild(opt);
        });
        sel.value = valPrev;
    };

    poblarSel("cal_filtro_tipo", datosApp.tipologias, "Todas tipologías");
    poblarSel("cal_filtro_equipo", datosApp.equipos, "Todos equipos");
    poblarSel("cal_filtro_estado", datosApp.estados, "Todos estados");

    if (calEstado.inicializado) return;
    calEstado.inicializado = true;

    // Cambio de vista
    document.querySelectorAll('input[name="cal_vista"]').forEach(radio => {
        radio.addEventListener("change", function() {
            calEstado.vista = this.value;
            renderizarCalendario();
        });
    });

    // Filtros y ordenación en tiempo real
    document.getElementById("cal_busqueda").addEventListener("input", e => {
        calEstado.busqueda = e.target.value.trim().toLowerCase();
        renderizarCalendario();
    });
    document.getElementById("cal_filtro_tipo").addEventListener("change", e => {
        calEstado.filtroTipo = e.target.value;
        renderizarCalendario();
    });
    document.getElementById("cal_filtro_equipo").addEventListener("change", e => {
        calEstado.filtroEquipo = e.target.value;
        renderizarCalendario();
    });
    document.getElementById("cal_filtro_estado").addEventListener("change", e => {
        calEstado.filtroEstado = e.target.value;
        renderizarCalendario();
    });
    document.getElementById("cal_ordenar").addEventListener("change", e => {
        calEstado.ordenPor = e.target.value;
        renderizarCalendario();
    });
    document.getElementById("cal_multidia_solo_periodo").addEventListener("change", e => {
        calEstado.soloMultidiaPeriodo = e.target.checked;
        renderizarCalendario();
    });

    // Modal de edición rápida: recálculo de compañeros al cambiar equipo
    document.getElementById("qr_equipo").addEventListener("change", function() {
        _qrActualizarPreviewCompaneros(this.value, this.value !== calEstado.equipoOriginalModal);
    });

    // Submit de edición rápida
    document.getElementById("formEdicionRapida").addEventListener("submit", guardarEdicionRapida);
}

function calIrAHoy() {
    calEstado.fechaFoco = _calHoyLocal();
    renderizarCalendario();
}

function calMoverPeriodo(direccion) {
    const f = calEstado.fechaFoco;
    if (calEstado.vista === 'diaria') {
        calEstado.fechaFoco = _calSumarDias(f, direccion);
    } else if (calEstado.vista === 'semanal') {
        calEstado.fechaFoco = _calSumarDias(f, direccion * 7);
    } else {
        calEstado.fechaFoco = new Date(f.getFullYear(), f.getMonth() + direccion, 1);
    }
    renderizarCalendario();
}

function calIrAFechaEnVistaDiaria(isoFecha) {
    const d = _calParseISO(isoFecha);
    if (!d) return;
    calEstado.fechaFoco = d;
    calEstado.vista = 'diaria';
    const rDiaria = document.getElementById("cal_v_diaria");
    if (rDiaria) rDiaria.checked = true;
    renderizarCalendario();
}

function calLimpiarFiltros() {
    calEstado.busqueda = '';
    calEstado.filtroTipo = '';
    calEstado.filtroEquipo = '';
    calEstado.filtroEstado = '';
    calEstado.ordenPor = 'fecha';

    document.getElementById("cal_busqueda").value = '';
    document.getElementById("cal_filtro_tipo").value = '';
    document.getElementById("cal_filtro_equipo").value = '';
    document.getElementById("cal_filtro_estado").value = '';
    document.getElementById("cal_ordenar").value = 'fecha';
    renderizarCalendario();
}

// --- VISIBILIDAD POR ROL, FILTRADO Y ORDENACIÓN ---
function _calObtenerTareasFiltradasYOrdenadas() {
    const esAdmin = (rolValidado || "").toLowerCase() === "admin";
    const emailLog = (usuarioValidado || "").trim().toLowerCase();

    // 1. Permisos: Admin ve todo; Usuario ve tareas donde figura en Col N (companeros)
    let tareas = (datosApp.tareas || []).filter(t => {
        if (esAdmin) return true;
        const listaComp = (t.companeros || "")
            .split(';')
            .map(c => c.trim().toLowerCase())
            .filter(Boolean);
        return listaComp.includes(emailLog);
    });

    // 2. Filtros activos
    tareas = tareas.filter(t => {
        if (calEstado.filtroTipo && String(t.tipo) !== String(calEstado.filtroTipo)) return false;
        if (calEstado.filtroEstado && String(t.estado) !== String(calEstado.filtroEstado)) return false;

        if (calEstado.filtroEquipo) {
            const { eqObj } = _calResolverEquipoYUsuarios(calEstado.filtroEquipo);
            const eqTareaNorm = String(t.equipo || "").trim().toLowerCase();
            const matchId = eqObj && eqTareaNorm === String(eqObj.id || "").trim().toLowerCase();
            const matchNom = eqObj && eqTareaNorm === String(eqObj.nombre || "").trim().toLowerCase();
            if (!matchId && !matchNom && eqTareaNorm !== String(calEstado.filtroEquipo).trim().toLowerCase()) {
                return false;
            }
        }

        if (calEstado.busqueda) {
            const bolsa = [
                t.descripcion_corta,
                _calNombreLugar(t.lugar),
                _calNombreEquipo(t.equipo),
                _calNombreTipo(t.tipo),
                _calNombreEstado(t.estado),
                t.etiquetas,
                t.parte,
                t.nota
            ].join(" ").toLowerCase();
            if (!bolsa.includes(calEstado.busqueda)) return false;
        }
        return true;
    });

    // 3. Ordenación
    tareas.sort((a, b) => {
        if (calEstado.ordenPor === 'tipo') {
            return _calNombreTipo(a.tipo).localeCompare(_calNombreTipo(b.tipo), 'es');
        }
        if (calEstado.ordenPor === 'equipo') {
            return _calNombreEquipo(a.equipo).localeCompare(_calNombreEquipo(b.equipo), 'es');
        }
        if (calEstado.ordenPor === 'estado') {
            return _calNombreEstado(a.estado).localeCompare(_calNombreEstado(b.estado), 'es');
        }
        // Por defecto: fecha_inicio ascendente
        const fa = convertirAFechaInput(a.fecha_inicio) || "9999-12-31";
        const fb = convertirAFechaInput(b.fecha_inicio) || "9999-12-31";
        return fa.localeCompare(fb);
    });

    return tareas;
}

function _calRangoVisible() {
    const f = calEstado.fechaFoco;
    if (calEstado.vista === 'diaria') {
        return { inicio: f, fin: f };
    }
    if (calEstado.vista === 'semanal') {
        const lunes = _calInicioSemanaLunes(f);
        return { inicio: lunes, fin: _calSumarDias(lunes, 6) };
    }
    // Mensual: desde el lunes de la primera semana hasta el domingo de la última
    const primeroMes = new Date(f.getFullYear(), f.getMonth(), 1);
    const ultimoMes = new Date(f.getFullYear(), f.getMonth() + 1, 0);
    const inicioGrid = _calInicioSemanaLunes(primeroMes);
    const diaFin = ultimoMes.getDay();
    const finGrid = diaFin === 0 ? ultimoMes : _calSumarDias(ultimoMes, 7 - diaFin);
    return { inicio: inicioGrid, fin: finGrid };
}

function _calTareaCubreDia(tarea, isoDia) {
    const ini = convertirAFechaInput(tarea.fecha_inicio);
    const fin = convertirAFechaInput(tarea.fecha_fin) || ini;
    if (!ini) return false;
    return isoDia >= ini && isoDia <= fin;
}

function _calTareaSolapaRango(tarea, isoIniRango, isoFinRango) {
    const ini = convertirAFechaInput(tarea.fecha_inicio);
    const fin = convertirAFechaInput(tarea.fecha_fin) || ini;
    if (!ini) return false;
    return ini <= isoFinRango && fin >= isoIniRango;
}

// --- RENDERIZADO PRINCIPAL ---
function renderizarCalendario() {
    const tareas = _calObtenerTareasFiltradasYOrdenadas();
    const rango = _calRangoVisible();
    const isoIniRango = _calAISO(rango.inicio);
    const isoFinRango = _calAISO(rango.fin);

    // 1. Título del periodo
    const elTitulo = document.getElementById("cal_titulo_periodo");
    if (calEstado.vista === 'diaria') {
        elTitulo.textContent = calEstado.fechaFoco.toLocaleDateString('es-ES', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        });
    } else if (calEstado.vista === 'semanal') {
        elTitulo.textContent = `${formatoFechaCorta(isoIniRango)} – ${formatoFechaCorta(isoFinRango)}`;
    } else {
        elTitulo.textContent = calEstado.fechaFoco.toLocaleDateString('es-ES', {
            month: 'long', year: 'numeric'
        });
    }

    // 2. Panel de tareas de varios días
    _calRenderizarMultidia(tareas, isoIniRango, isoFinRango);

    // 3. Vista seleccionada
    const cont = document.getElementById("cal_contenedor_principal");
    if (calEstado.vista === 'diaria') {
        cont.innerHTML = _calHTMLVistaDiaria(tareas, _calAISO(calEstado.fechaFoco));
    } else if (calEstado.vista === 'semanal') {
        cont.innerHTML = _calHTMLVistaSemanal(tareas, rango.inicio);
    } else {
        cont.innerHTML = _calHTMLVistaMensual(tareas, rango.inicio, rango.fin);
    }
}

// --- PANEL DE TAREAS MULTIDÍA ---
function _calRenderizarMultidia(tareas, isoIniRango, isoFinRango) {
    const cont = document.getElementById("cal_lista_multidia");
    const badge = document.getElementById("cal_badge_multidia");

    const multidia = tareas.filter(t => {
        const dur = _calDuracionDias(t.fecha_inicio, t.fecha_fin);
        if (dur <= 1) return false;
        if (calEstado.soloMultidiaPeriodo) {
            return _calTareaSolapaRango(t, isoIniRango, isoFinRango);
        }
        return true;
    });

    if (badge) badge.textContent = multidia.length;

    if (multidia.length === 0) {
        cont.innerHTML = `<div class="text-muted small text-center py-2">No hay tareas de varios días con los filtros actuales.</div>`;
        return;
    }

    let html = `<div class="list-group list-group-flush">`;
    multidia.forEach(t => {
        const dur = _calDuracionDias(t.fecha_inicio, t.fecha_fin);
        const color = _calClaseColorEstado(t.estado);
        const fIniISO = convertirAFechaInput(t.fecha_inicio);

        html += `
            <div class="list-group-item px-2 py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div class="flex-grow-1" style="cursor:pointer;" onclick="abrirEdicionRapida('${t.id}')">
                    <div class="fw-bold small text-dark">
                        <span class="badge text-bg-warning me-1">${dur} días</span>
                        ${t.descripcion_corta || "(Sin descripción)"}
                        <span class="text-muted fw-normal">· ${_calNombreLugar(t.lugar)}</span>
                    </div>
                    <div class="d-flex flex-wrap gap-1 mt-1" style="font-size:0.72rem;">
                        <span class="badge ${color.badge}">${_calNombreEstado(t.estado)}</span>
                        <span class="badge bg-dark">${_calNombreEquipo(t.equipo)}</span>
                        <span class="badge bg-secondary">${_calNombreTipo(t.tipo)}</span>
                        <span class="text-muted border rounded px-1 bg-light">
                            <i class="bi bi-calendar-event"></i> ${formatoFechaCorta(t.fecha_inicio)} → ${formatoFechaCorta(t.fecha_fin)}
                        </span>
                    </div>
                </div>
                <div class="d-flex gap-1">
                    <button class="btn btn-sm btn-outline-secondary" onclick="calIrAFechaEnVistaDiaria('${fIniISO}')" title="Ver día de inicio">
                        <i class="bi bi-eye"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-primary" onclick="abrirEdicionRapida('${t.id}')" title="Edición rápida">
                        <i class="bi bi-lightning-charge"></i>
                    </button>
                </div>
            </div>`;
    });
    html += `</div>`;
    cont.innerHTML = html;
}

// --- TARJETA COMPACTA PARA SEMANA / MES ---
function _calHTMLTarjetaEvento(t, isoDiaActual, esCompacta = false) {
    const color = _calClaseColorEstado(t.estado);
    const dur = _calDuracionDias(t.fecha_inicio, t.fecha_fin);
    const nomEq = _calNombreEquipo(t.equipo);
    const nomTipo = _calNombreTipo(t.tipo);
    const fIniCorta = formatoFechaCorta(t.fecha_inicio);
    const badgeMulti = dur > 1 ? `<span class="badge text-bg-warning text-dark" title="Duración: ${dur} días">${dur}d</span>` : "";

    const tooltip = `${t.descripcion_corta || ''} | ${_calNombreLugar(t.lugar)} | ${nomEq} | ${nomTipo} | Inicio: ${fIniCorta}`;

    return `
        <div class="cal-event ${color.card}" onclick="abrirEdicionRapida('${t.id}')" title="${tooltip.replace(/"/g, '&quot;')}">
            <div class="cal-event-title">${t.descripcion_corta || "(Sin descripción)"}</div>
            <div class="cal-event-meta">
                ${badgeMulti}
                <span class="badge bg-dark">${nomEq}</span>
                <span class="badge bg-secondary">${nomTipo}</span>
                ${!esCompacta ? `<span class="text-muted"><i class="bi bi-calendar-event"></i> ${fIniCorta}</span>` : `<span class="text-muted">${fIniCorta.slice(0,5)}</span>`}
            </div>
        </div>`;
}

// --- VISTA DIARIA ---
function _calHTMLVistaDiaria(tareas, isoDia) {
    const delDia = tareas.filter(t => _calTareaCubreDia(t, isoDia));
    if (delDia.length === 0) {
        return `<div class="text-center text-muted py-5">
            <i class="bi bi-calendar-x fs-1"></i>
            <p class="mt-2 mb-0">No hay tareas programadas para el ${formatoFechaCorta(isoDia)}.</p>
        </div>`;
    }

    let html = `<div class="d-flex flex-column gap-2">`;
    delDia.forEach(t => {
        const color = _calClaseColorEstado(t.estado);
        const dur = _calDuracionDias(t.fecha_inicio, t.fecha_fin);
        const etiquetas = (t.etiquetas || "").split(";").map(e => e.trim()).filter(Boolean);
        const etqHtml = etiquetas.map(e => `<span class="badge bg-light text-dark border"><i class="bi bi-tag"></i> ${e}</span>`).join(" ");

        html += `
            <div class="p-3 bg-white border rounded shadow-sm d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3"
                 style="border-left: 5px solid ${color.card === 'ev-ok' ? '#198754' : color.card === 'ev-warn' ? '#ffc107' : '#0d6efd'} !important;">
                <div class="flex-grow-1" style="cursor:pointer;" onclick="abrirEdicionRapida('${t.id}')">
                    <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                        <span class="fw-bold fs-6 text-dark">${t.descripcion_corta || "(Sin descripción)"}</span>
                        <span class="text-muted small">· ${_calNombreLugar(t.lugar)}</span>
                    </div>
                    <div class="d-flex flex-wrap align-items-center gap-2 small">
                        <span class="badge ${color.badge}">${_calNombreEstado(t.estado)}</span>
                        <span class="badge bg-dark"><i class="bi bi-people"></i> ${_calNombreEquipo(t.equipo)}</span>
                        <span class="badge bg-secondary">${_calNombreTipo(t.tipo)}</span>
                        <span class="border rounded px-2 py-0 bg-light text-dark">
                            <i class="bi bi-calendar-event text-muted"></i> Inicio: ${formatoFechaCorta(t.fecha_inicio)}
                            ${dur > 1 ? ` → ${formatoFechaCorta(t.fecha_fin)} (${dur}d)` : ''}
                        </span>
                        ${etqHtml}
                    </div>
                </div>
                <div class="d-flex gap-2">
                    <button class="btn btn-sm btn-outline-success fw-bold" onclick="abrirEdicionRapida('${t.id}')">
                        <i class="bi bi-lightning-charge"></i> Rápida
                    </button>
                    <button class="btn btn-sm btn-outline-primary fw-bold" onclick="prepararEdicion('${t.id}', 'calendario-section')">
                        <i class="bi bi-pencil-square"></i> Completa
                    </button>
                </div>
            </div>`;
    });
    html += `</div>`;
    return html;
}

// --- VISTA SEMANAL ---
function _calHTMLVistaSemanal(tareas, lunesDate) {
    const diasNombres = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
    const hoyISO = _calAISO(_calHoyLocal());

    let html = `<div class="cal-grid-wrap"><div class="cal-grid-7">`;
    for (let i = 0; i < 7; i++) {
        const d = _calSumarDias(lunesDate, i);
        const iso = _calAISO(d);
        const esHoy = iso === hoyISO;
        html += `<div class="cal-day-header ${esHoy ? 'text-primary bg-primary bg-opacity-10' : ''}"
                      style="cursor:pointer;" onclick="calIrAFechaEnVistaDiaria('${iso}')">
            ${diasNombres[i]} ${d.getDate()}/${d.getMonth() + 1}
        </div>`;
    }

    for (let i = 0; i < 7; i++) {
        const d = _calSumarDias(lunesDate, i);
        const iso = _calAISO(d);
        const esHoy = iso === hoyISO;
        const delDia = tareas.filter(t => _calTareaCubreDia(t, iso));

        html += `<div class="cal-cell cal-week-cell ${esHoy ? 'cal-today' : ''}">`;
        if (delDia.length === 0) {
            html += `<span class="text-muted opacity-50 small text-center mt-2">—</span>`;
        } else {
            delDia.forEach(t => { html += _calHTMLTarjetaEvento(t, iso, false); });
        }
        html += `</div>`;
    }
    html += `</div></div>`;
    return html;
}

// --- VISTA MENSUAL ---
function _calHTMLVistaMensual(tareas, inicioGrid, finGrid) {
    const diasNombres = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
    const mesFoco = calEstado.fechaFoco.getMonth();
    const hoyISO = _calAISO(_calHoyLocal());

    let html = `<div class="cal-grid-wrap"><div class="cal-grid-7">`;
    diasNombres.forEach(nom => { html += `<div class="cal-day-header">${nom}</div>`; });

    let cursor = new Date(inicioGrid);
    while (cursor <= finGrid) {
        const iso = _calAISO(cursor);
        const esHoy = iso === hoyISO;
        const fueraMes = cursor.getMonth() !== mesFoco;
        const delDia = tareas.filter(t => _calTareaCubreDia(t, iso));

        html += `<div class="cal-cell ${esHoy ? 'cal-today' : ''} ${fueraMes ? 'cal-outside' : ''}">
            <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="cal-day-num" onclick="calIrAFechaEnVistaDiaria('${iso}')" title="Ver día completo">${cursor.getDate()}</span>
                ${delDia.length > 0 ? `<span class="badge rounded-pill text-bg-light border text-muted" style="font-size:0.65rem;">${delDia.length}</span>` : ''}
            </div>`;

        delDia.slice(0, 4).forEach(t => { html += _calHTMLTarjetaEvento(t, iso, true); });
        if (delDia.length > 4) {
            html += `<button class="btn btn-link btn-sm p-0 text-start text-decoration-none fw-bold" style="font-size:0.72rem;"
                             onclick="calIrAFechaEnVistaDiaria('${iso}')">+${delDia.length - 4} más...</button>`;
        }

        html += `</div>`;
        cursor = _calSumarDias(cursor, 1);
    }

    html += `</div></div>`;
    return html;
}

// ================================================================
// EDICIÓN RÁPIDA (Modal)
// ================================================================
function abrirEdicionRapida(idTarea) {
    const tarea = (datosApp.tareas || []).find(t => String(t.id) === String(idTarea));
    if (!tarea) return;

    const esAdmin = (rolValidado || "").toLowerCase() === "admin";

    document.getElementById("qr_id_tarea").value = tarea.id;
    document.getElementById("qr_subtitulo_lugar").textContent =
        `${_calNombreLugar(tarea.lugar)} · ${_calNombreTipo(tarea.tipo)}`;
    document.getElementById("qr_descripcion_corta").value = tarea.descripcion_corta || "";
    document.getElementById("qr_fecha_inicio").value = convertirAFechaInput(tarea.fecha_inicio);
    document.getElementById("qr_fecha_fin").value = convertirAFechaInput(tarea.fecha_fin || tarea.fecha_inicio);

    // Poblar Estado
    const selEstado = document.getElementById("qr_estado");
    selEstado.innerHTML = "";
    (datosApp.estados || []).forEach(est => {
        const opt = document.createElement("option");
        opt.value = est.id;
        opt.text = est.nombre;
        selEstado.appendChild(opt);
    });
    selEstado.value = tarea.estado || "";

    // Poblar Equipos
    const selEquipo = document.getElementById("qr_equipo");
    selEquipo.innerHTML = '<option value="">Sin equipo</option>';
    (datosApp.equipos || []).forEach(eq => {
        const opt = document.createElement("option");
        // Valor preferente compatible con u.extra
        const { valorEquipoBD } = _calResolverEquipoYUsuarios(eq.id);
        opt.value = valorEquipoBD;
        opt.text = eq.nombre;
        selEquipo.appendChild(opt);
    });

    const { valorEquipoBD: eqActualBD } = _calResolverEquipoYUsuarios(tarea.equipo);
    selEquipo.value = eqActualBD || tarea.equipo || "";
    calEstado.equipoOriginalModal = selEquipo.value;
    selEquipo.disabled = !esAdmin; // Solo admin reasigna equipo

    // Mostrar compañeros actuales guardados en la tarea
    _qrMostrarCompanerosActuales(tarea.companeros);

    // Etiquetas (Col S)
    const contEtq = document.getElementById("qr_etiquetas_container");
    const guardadas = (tarea.etiquetas || "").split(";").map(e => e.trim()).filter(Boolean);
    contEtq.innerHTML = "";

    if (esAdmin) {
        (datosApp.notas || []).forEach((n, idx) => {
            const activa = guardadas.includes(String(n.id));
            contEtq.innerHTML += `
                <input type="checkbox" class="btn-check qr-chk-etiqueta" id="qr_etq_${idx}"
                       value="${n.id}" ${activa ? "checked" : ""} autocomplete="off">
                <label class="btn btn-sm rounded-pill px-2 py-1 btn-outline-secondary"
                       for="qr_etq_${idx}" title="${(n.nombre || '').replace(/"/g, '&quot;')}">
                    <i class="bi bi-tag"></i> ${n.id}
                </label>`;
        });
    } else {
        contEtq.innerHTML = guardadas.length
            ? guardadas.map(e => `<span class="badge text-bg-secondary px-2 py-1"><i class="bi bi-tag"></i> ${e}</span>`).join(" ")
            : `<span class="text-muted small fst-italic">Sin etiquetas</span>`;
    }

    // Botón Edición Profunda
    document.getElementById("qr_btn_edicion_profunda").onclick = () => {
        if (modalEdicionRapidaInst) modalEdicionRapidaInst.hide();
        prepararEdicion(tarea.id, 'calendario-section');
    };

    const modalEl = document.getElementById("modalEdicionRapida");
    modalEdicionRapidaInst = bootstrap.Modal.getOrCreateInstance(modalEl);
    modalEdicionRapidaInst.show();
}

function _qrMostrarCompanerosActuales(companerosStr) {
    const emails = (companerosStr || "").split(";").map(e => e.trim()).filter(Boolean);
    const nombres = emails.map(em => {
        const u = (datosApp.usuarios || []).find(x => x.id.toLowerCase() === em.toLowerCase());
        return u ? u.nombre : em;
    });
    document.getElementById("qr_preview_companeros").textContent = nombres.length ? nombres.join(", ") : "Ninguno";
    document.getElementById("qr_aviso_equipo").classList.add("d-none");
}

function _qrActualizarPreviewCompaneros(nuevoEquipoVal, haCambiado) {
    const aviso = document.getElementById("qr_aviso_equipo");
    const { usuariosEquipo } = _calResolverEquipoYUsuarios(nuevoEquipoVal);

    if (haCambiado) {
        aviso.classList.remove("d-none");
        document.getElementById("qr_preview_companeros").textContent = usuariosEquipo.length
            ? usuariosEquipo.map(u => u.nombre).join(", ")
            : "Sin usuarios registrados en este equipo";
    } else {
        const idTarea = document.getElementById("qr_id_tarea").value;
        const tarea = (datosApp.tareas || []).find(t => String(t.id) === String(idTarea));
        _qrMostrarCompanerosActuales(tarea ? tarea.companeros : "");
    }
}

// Atajos de fecha y estado en el modal rápido
function qrMoverFechas(dias) {
    const elIni = document.getElementById("qr_fecha_inicio");
    const elFin = document.getElementById("qr_fecha_fin");
    const d1 = _calParseISO(elIni.value);
    const d2 = _calParseISO(elFin.value || elIni.value);
    if (!d1 || !d2) return;
    elIni.value = _calAISO(_calSumarDias(d1, dias));
    elFin.value = _calAISO(_calSumarDias(d2, dias));
}

function qrExtenderFin(dias) {
    const elFin = document.getElementById("qr_fecha_fin");
    const d2 = _calParseISO(elFin.value || document.getElementById("qr_fecha_inicio").value);
    if (!d2) return;
    elFin.value = _calAISO(_calSumarDias(d2, dias));
}

function qrPonerHoy() {
    const elIni = document.getElementById("qr_fecha_inicio");
    const elFin = document.getElementById("qr_fecha_fin");
    const dur = _calDuracionDias(elIni.value, elFin.value);
    const hoy = _calHoyLocal();
    elIni.value = _calAISO(hoy);
    elFin.value = _calAISO(_calSumarDias(hoy, dur - 1));
}

function qrMarcarFinalizada() {
    const sel = document.getElementById("qr_estado");
    const estFin = (datosApp.estados || []).find(e => {
        const n = (e.nombre || "").toLowerCase();
        return n.includes("resuelto") || n.includes("cerrado") || n.includes("fin");
    });
    if (estFin) sel.value = estFin.id;
    else alert("No se encontró un estado de cierre automático. Selecciónalo en el desplegable.");
}

// --- GUARDADO RÁPIDO AL BACKEND (Conservando TODAS las columnas intactas) ---
async function guardarEdicionRapida(e) {
    e.preventDefault();

    const idTarea = document.getElementById("qr_id_tarea").value;
    const tarea = (datosApp.tareas || []).find(t => String(t.id) === String(idTarea));
    if (!tarea) return;

    const btn = document.getElementById("qr_btn_guardar");
    const txtOriginal = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Guardando...';

    try {
        const esAdmin = (rolValidado || "").toLowerCase() === "admin";
        const nuevaDesc = document.getElementById("qr_descripcion_corta").value.trim();
        const nuevaFIni = document.getElementById("qr_fecha_inicio").value;
        const nuevaFFin = document.getElementById("qr_fecha_fin").value;
        const nuevoEstado = document.getElementById("qr_estado").value;

        if (nuevaFFin < nuevaFIni) {
            alert("⚠️ La fecha fin no puede ser anterior a la fecha inicio.");
            btn.disabled = false;
            btn.innerHTML = txtOriginal;
            return;
        }

        // Equipo y Compañeros: si el admin cambió el equipo, reasignar Col L y TODOS los miembros de ese equipo en Col N
        let equipoFinal = tarea.equipo || "";
        let companerosFinal = tarea.companeros || "";
        let usuarioFinal = tarea.usuario || usuarioValidado;
        let cambioEquipoTexto = "";

        if (esAdmin) {
            const equipoSelec = document.getElementById("qr_equipo").value;
            if (equipoSelec !== calEstado.equipoOriginalModal) {
                const { usuariosEquipo, valorEquipoBD } = _calResolverEquipoYUsuarios(equipoSelec);
                equipoFinal = valorEquipoBD;
                companerosFinal = usuariosEquipo.map(u => u.id).join(";");
                if (usuariosEquipo.length > 0) {
                    usuarioFinal = usuariosEquipo[0].id;
                }
                cambioEquipoTexto = `  ~ Equipo: ${_calNombreEquipo(tarea.equipo)} → ${_calNombreEquipo(equipoFinal)} (${usuariosEquipo.length} comp.)\n`;
            }
        }

        // Etiquetas (Col S)
        const hayChecks = document.querySelectorAll(".qr-chk-etiqueta").length > 0;
        const etiquetasFinal = (esAdmin && hayChecks)
            ? Array.from(document.querySelectorAll(".qr-chk-etiqueta:checked")).map(c => c.value).join(";")
            : _campoTarea(tarea, "etiquetas", "Etiquetas");

        // Trazabilidad compacta en Col O (actuaciones)
        const fechaHoy = new Date().toLocaleDateString('es-ES');
        const ref = Math.random().toString(36).substring(2, 10);
        let detallesCambio = "";
        if (nuevaDesc !== (tarea.descripcion_corta || "")) detallesCambio += `  ~ Desc: ${nuevaDesc}\n`;
        if (nuevaFIni !== convertirAFechaInput(tarea.fecha_inicio) || nuevaFFin !== convertirAFechaInput(tarea.fecha_fin)) {
            detallesCambio += `  ~ Fechas: ${nuevaFIni} → ${nuevaFFin}\n`;
        }
        if (String(nuevoEstado) !== String(tarea.estado)) {
            detallesCambio += `  ~ Estado: ${_calNombreEstado(tarea.estado)} → ${_calNombreEstado(nuevoEstado)}\n`;
        }
        if (cambioEquipoTexto) detallesCambio += cambioEquipoTexto;
        if (!detallesCambio) detallesCambio = "  (edición rápida desde calendario)\n";

        const historialPrevio = _campoTarea(tarea, "actuaciones", "Actuaciones");
        const entradaNueva = `[MOD-RÁPIDA] REF:${ref} | ${fechaHoy} | ${usuarioValidado}\n${detallesCambio.trimEnd()}`;
        const actuacionesFinal = historialPrevio
            ? `${historialPrevio}\n══════════════════════════════════════\n${entradaNueva}`
            : entradaNueva;

        // Payload completo para no perder ningún campo en doPost (modo editar)
        const payload = {
            modo: "editar",
            idRegistro: tarea.id,
            lugar: tarea.lugar,
            tipo: tarea.tipo,
            estado: nuevoEstado,
            descripcion_corta: nuevaDesc,
            parte: tarea.parte || "",
            fecha_inicio: nuevaFIni,
            fecha_fin: nuevaFFin,
            usuario: usuarioFinal,
            equipo: equipoFinal,
            companeros: companerosFinal,

            nota: _campoTarea(tarea, "nota", "Nota"),
            actuaciones: actuacionesFinal,
            asignadoPor: _campoTarea(tarea, "asignadoPor", "asignado_por"),
            idOrigen: _campoTarea(tarea, "idOrigen", "origen"),
            idSolicitante: _campoTarea(tarea, "idSolicitante", "solicitante"),
            etiquetas: etiquetasFinal,
            fecha_solicitud: convertirAFechaInput(_campoTarea(tarea, "fecha_solicitud", "fechaSolicitud")),

            imagenBase64: "",
            mimeType: "",
            nombreArchivo: "",
            imagen_actual_url: tarea.imagen || "",
            imagen2Base64: "",
            mimeType2: "",
            nombreArchivo2: "",
            imagen_actual_url2: tarea.imagen2 || ""
        };

        const resp = await fetch(API_URL, {
            method: 'POST',
            body: JSON.stringify(payload),
            headers: { 'Content-Type': 'text/plain;charset=utf-8' }
        });
        const data = await resp.json();

        if (data.estado === "ok") {
            btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Actualizando...';
            await cargarDatosDesdeAPI(false, "tareas");
            if (modalEdicionRapidaInst) modalEdicionRapidaInst.hide();
            renderizarCalendario();
        } else {
            alert("❌ Error al guardar: " + data.error);
        }
    } catch (err) {
        console.error("Error en edición rápida:", err);
        alert("⚠️ Error de red al guardar los cambios rápidos.");
    } finally {
        btn.disabled = false;
        btn.innerHTML = txtOriginal;
    }
}