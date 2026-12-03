// Doors OS: um painel em cada monitor do Cinnamon.
//
// O Cinnamon não tem "copiar painel": com dois monitores, o segundo fica sem
// painel até o usuário criar um e montar os applets na mão. Esta extensão
// olha os monitores ao entrar na sessão e sempre que um monitor é ligado ou
// desligado. Monitor sem nenhum painel ganha um igual ao do monitor principal
// (mesma posição, altura e tamanhos), com os mesmos applets da esquerda e do
// centro (menu, lista de janelas...) e, da direita, só relógio e "mostrar a
// área de trabalho". Bandeja, rede, som, bateria etc. continuam só no
// principal (a bandeja só funciona em um painel). A configuração de cada
// applet (favoritos fixados, formato do relógio...) é copiada junto.
//
// Quem cuida de esconder o painel quando o monitor sai e de mostrar de novo
// quando ele volta é o próprio Cinnamon: o painel fica guardado. Por isso a
// extensão só cria o painel uma vez por monitor. Se o usuário apagar o painel
// de um monitor, ela não recria (fica anotado em ~/.config/doors).
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const Mainloop = imports.mainloop;
const Main = imports.ui.main;
const Panel = imports.ui.panel;
const Extension = imports.ui.extension;

const APPLETS_DA_DIREITA = ['calendar@cinnamon.org', 'cornerbar@cinnamon.org', 'show-desktop@cinnamon.org'];
const NUNCA_COPIAR = ['systray@cinnamon.org', 'xapp-status@cinnamon.org'];
// chaves "id:valor" de cada painel
const CHAVES_POR_PAINEL = ['panels-height', 'panels-autohide', 'panels-show-delay', 'panels-hide-delay'];
// chaves JSON [{panelId, left, center, right}, ...]
const CHAVES_JSON = ['panel-zone-icon-sizes', 'panel-zone-symbolic-icon-sizes', 'panel-zone-text-sizes'];
const POSICOES = ['bottom', 'top', 'left', 'right'];

let sinalMonitores = 0;
let espera = 0;

function init(meta) {}

function arquivoAnotacao() {
    return GLib.build_filenamev([GLib.get_user_config_dir(), 'doors', 'painel-por-monitor']);
}

// monitores (índice do Cinnamon) que já ganharam painel desta extensão
function lerAnotacao() {
    try {
        const [ok, dados] = GLib.file_get_contents(arquivoAnotacao());
        if (!ok) return [];
        return new TextDecoder().decode(dados).split(/\s+/).filter(s => s !== '').map(Number);
    } catch (e) {
        return [];
    }
}

function gravarAnotacao(lista) {
    try {
        const caminho = arquivoAnotacao();
        GLib.mkdir_with_parents(GLib.path_get_dirname(caminho), 0o755);
        GLib.file_set_contents(caminho, lista.join('\n') + '\n');
    } catch (e) {
        global.logError('painel-por-monitor: ' + e);
    }
}

function copiarConfigApplet(uuid, deId, paraId) {
    for (const base of [
        [GLib.get_user_config_dir(), 'cinnamon', 'spices', uuid],
        [GLib.get_home_dir(), '.cinnamon', 'configs', uuid],
    ]) {
        const de = Gio.File.new_for_path(GLib.build_filenamev(base.concat([deId + '.json'])));
        if (!de.query_exists(null)) continue;
        const para = Gio.File.new_for_path(GLib.build_filenamev(base.concat([paraId + '.json'])));
        try {
            de.copy(para, Gio.FileCopyFlags.OVERWRITE, null, null);
        } catch (e) {
            global.logError('painel-por-monitor: ' + e);
        }
        return;
    }
}

function copiarPropriedadesPainel(deId, paraId) {
    const s = global.settings;
    for (const chave of CHAVES_POR_PAINEL) {
        const valores = s.get_strv(chave);
        const dele = valores.find(v => v.split(':')[0] == deId);
        if (!dele) continue;
        const novos = valores.filter(v => v.split(':')[0] != paraId);
        novos.push(paraId + ':' + dele.split(':').slice(1).join(':'));
        s.set_strv(chave, novos);
    }
    for (const chave of CHAVES_JSON) {
        try {
            const lista = JSON.parse(s.get_string(chave));
            const dele = lista.find(z => z.panelId == deId);
            if (!dele) continue;
            const novos = lista.filter(z => z.panelId != paraId);
            novos.push(Object.assign({}, dele, {panelId: paraId}));
            s.set_string(chave, JSON.stringify(novos));
        } catch (e) {
            global.logError('painel-por-monitor: ' + e);
        }
    }
}

function podeCopiar(uuid, zona) {
    const real = uuid.replace('!', '');
    if (NUNCA_COPIAR.includes(real)) return false;
    try {
        if (Extension.get_max_instances(real, Extension.Type.APPLET) === 1) return false;
    } catch (e) {}
    return zona !== 'right' || APPLETS_DA_DIREITA.includes(real);
}

function verificar() {
    espera = 0;
    const nMonitores = global.display.get_n_monitors();
    if (nMonitores < 2) return GLib.SOURCE_REMOVE;

    // "id:monitor:posição", com o monitor no índice do Cinnamon (lógico)
    const paineis = Panel.getPanelsEnabledList()
        .map(p => p.split(':'))
        .filter(p => p.length === 3)
        .map(([id, mon, pos]) => ({id: parseInt(id), mon: parseInt(mon), pos}));
    if (paineis.length === 0) return GLib.SOURCE_REMOVE;

    // modelo: o painel do monitor principal (de preferência o de baixo ou o de cima).
    // Se o principal não tiver painel (o painel ficou no outro monitor quando o
    // principal foi trocado), vale o painel com mais applets de qualquer monitor.
    const applets = global.settings.get_strv('enabled-applets');
    const contar = p => applets.filter(a => a.split(':')[0] === 'panel' + p.id).length;
    const principal = Main.layoutManager.primaryIndex;
    const ordem = (a, b) => (b.mon === principal) - (a.mon === principal)
        || contar(b) - contar(a)
        || POSICOES.indexOf(a.pos) - POSICOES.indexOf(b.pos);
    const modelo = paineis.filter(p => p.mon < nMonitores && contar(p) > 0).sort(ordem)[0];
    if (!modelo) {
        global.log('painel-por-monitor: nenhum painel com applets para copiar');
        return GLib.SOURCE_REMOVE;
    }

    const anotados = lerAnotacao();
    const novos = [];
    for (let m = 0; m < nMonitores; m++) {
        if (paineis.some(p => p.mon === m)) continue;
        if (anotados.includes(m)) continue; // o usuário apagou o painel deste monitor
        novos.push(m);
    }
    global.log('painel-por-monitor: ' + nMonitores + ' monitores, modelo panel' + modelo.id +
               ' (monitor ' + modelo.mon + '), sem painel: ' + (novos.join(', ') || 'nenhum'));
    if (novos.length === 0) return GLib.SOURCE_REMOVE;

    const s = global.settings;
    const doModelo = applets.map(a => a.split(':'))
        .filter(a => a.length >= 5 && a[0] === 'panel' + modelo.id && podeCopiar(a[3], a[1]));
    let proximoId = Math.max(...paineis.map(p => p.id)) + 1;
    let proximoApplet = s.get_int('next-applet-id');
    for (const a of applets) {
        const id = parseInt(a.split(':')[4]);
        if (!isNaN(id) && id >= proximoApplet) proximoApplet = id + 1;
    }

    const listaPaineis = Panel.getPanelsEnabledList();
    const novosApplets = [];
    for (const m of novos) {
        const id = proximoId++;
        copiarPropriedadesPainel(modelo.id, id);
        listaPaineis.push(id + ':' + m + ':' + modelo.pos);
        for (const a of doModelo) {
            const novo = a.slice();
            novo[0] = 'panel' + id;
            novo[4] = String(proximoApplet++);
            copiarConfigApplet(a[3].replace('!', ''), a[4], novo[4]);
            novosApplets.push(novo.join(':'));
        }
        anotados.push(m);
    }

    // primeiro o painel (vazio), depois os applets nele
    Panel.setPanelsEnabledList(listaPaineis);
    s.set_int('next-applet-id', proximoApplet);
    s.set_strv('enabled-applets', applets.concat(novosApplets));
    gravarAnotacao(anotados);
    global.log('painel-por-monitor: painel novo no(s) monitor(es) ' + novos.join(', '));
    return GLib.SOURCE_REMOVE;
}

function agendar() {
    // deixa o Cinnamon terminar de montar os painéis dele antes
    if (espera) GLib.source_remove(espera);
    espera = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, verificar);
}

function enable() {
    sinalMonitores = Main.layoutManager.connect('monitors-changed', agendar);
    agendar();
}

function disable() {
    if (sinalMonitores) Main.layoutManager.disconnect(sinalMonitores);
    sinalMonitores = 0;
    if (espera) GLib.source_remove(espera);
    espera = 0;
}
