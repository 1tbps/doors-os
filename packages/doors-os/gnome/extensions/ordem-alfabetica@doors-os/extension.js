// Doors OS: grade de aplicativos sempre em ordem alfabética.
//
// O GNOME guarda a posição de cada ícone (org.gnome.shell app-picker-layout) e, depois
// que essa lista existe, app novo vai para o fim e app removido deixa buraco: a grade
// fica fora de ordem e espalhada por várias telas. Esta extensão reescreve essa lista em
// ordem alfabética (aplicativos e pastas juntos), sem buracos, sempre que ela muda:
// login, app instalado ou removido, ícone arrastado, pasta criada ou alterada.
// Também ordena o conteúdo das pastas (os assistentes do Doors ficam no começo de
// Sistema) e põe uma fileira a mais de ícones em cada tela (32 em vez de 24 numa tela
// larga), para caber tudo em menos telas.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

// linhas x colunas por tela; o GNOME escolhe a que combina com o formato do monitor
// (padrão do GNOME: 8x3, 6x4, 4x6 e 3x8)
const MODOS_DA_GRADE = [
    {rows: 9, columns: 3},
    {rows: 7, columns: 4},
    {rows: 5, columns: 6},
    {rows: 4, columns: 8},
];

// apps que ficam no começo da pasta, antes da ordem alfabética
const PRIMEIROS = ['doors-entrar-dominio.desktop', 'doors-pasta-scanner.desktop'];

const PASTAS = 'org.gnome.desktop.app-folders';

export default class OrdemAlfabetica extends Extension {
    enable() {
        this._appDisplay = Main.overview._overview?._controls?._appDisplay ?? null;
        if (!this._appDisplay) {
            console.warn('ordem-alfabetica@doors-os: grade de aplicativos não encontrada');
            return;
        }

        this._comparar = new Intl.Collator(undefined, {sensitivity: 'base', numeric: true}).compare;
        this._arrastando = false;
        this._idOcioso = 0;
        this._pastas = new Gio.Settings({schema_id: PASTAS});

        this._appDisplay._grid.setGridModes(MODOS_DA_GRADE);

        // a grade terminou de se montar (login, app instalado/removido, pasta mudou)
        this._appDisplay.connectObject('view-loaded', () => this._agendar(), this);
        // alguém (o GNOME, ao arrastar um ícone) gravou outra ordem
        global.settings.connectObject('changed::app-picker-layout', () => this._agendar(), this);
        this._pastas.connectObject('changed::folder-children', () => this._agendar(), this);
        // o GNOME escolheu outro tamanho de tela (linhas x colunas): refaz as telas
        this._appDisplay._grid.layout_manager.connectObject(
            'notify::rows-per-page', () => this._agendar(),
            'notify::columns-per-page', () => this._agendar(), this);
        Main.overview.connectObject(
            'item-drag-begin', () => (this._arrastando = true),
            'item-drag-end', () => {
                this._arrastando = false;
                this._agendar();
            }, this);

        this._agendar();
    }

    disable() {
        if (this._idOcioso) {
            GLib.source_remove(this._idOcioso);
            this._idOcioso = 0;
        }
        if (!this._appDisplay)
            return;
        this._appDisplay.disconnectObject(this);
        global.settings.disconnectObject(this);
        this._pastas.disconnectObject(this);
        this._appDisplay._grid.layout_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._appDisplay._grid.setGridModes(null);
        this._appDisplay = null;
        this._pastas = null;
    }

    _agendar() {
        if (this._idOcioso)
            return;
        this._idOcioso = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._idOcioso = 0;
            try {
                this._ordenar();
            } catch (e) {
                console.error(`ordem-alfabetica@doors-os: ${e}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _ordenar() {
        if (this._arrastando || this._appDisplay._placeholder)
            return;

        this._ordenarPastas();

        // aplicativos e pastas da grade principal, por nome
        const itens = this._appDisplay.getAllItems()
            .filter(item => item.visible && item.id && item.name)
            .sort((a, b) => this._comparar(a.name, b.name));
        const porTela = this._appDisplay._grid.itemsPerPage;
        if (!itens.length || !porTela)
            return;

        const desejado = [];
        for (let i = 0; i < itens.length; i += porTela)
            desejado.push(itens.slice(i, i + porTela).map(item => item.id));

        if (JSON.stringify(desejado) === JSON.stringify(this._layoutAtual()))
            return;

        const telas = desejado.map(ids => {
            const tela = {};
            ids.forEach((id, posicao) => {
                tela[id] = new GLib.Variant('a{sv}', {position: GLib.Variant.new_int32(posicao)});
            });
            return tela;
        });
        // grava direto na configuração: o GNOME relê e move os ícones (layout-changed)
        global.settings.set_value('app-picker-layout', new GLib.Variant('aa{sv}', telas));
    }

    // layout gravado hoje, como lista de telas com os ids na ordem das posições
    _layoutAtual() {
        return global.settings.get_value('app-picker-layout').recursiveUnpack().map(tela =>
            Object.entries(tela)
                .sort((a, b) => a[1].position - b[1].position)
                .map(([id]) => id));
    }

    _ordenarPastas() {
        const sistema = Shell.AppSystem.get_default();
        const nome = id => sistema.lookup_app(id)?.get_name() ?? id;

        for (const pasta of this._pastas.get_strv('folder-children')) {
            const config = new Gio.Settings({
                schema_id: `${PASTAS}.folder`,
                path: `/org/gnome/desktop/app-folders/folders/${pasta}/`,
            });
            const atual = config.get_strv('apps');
            const ordenado = [...atual].sort((a, b) => {
                const pa = PRIMEIROS.indexOf(a), pb = PRIMEIROS.indexOf(b);
                if (pa !== -1 || pb !== -1)
                    return (pa === -1 ? PRIMEIROS.length : pa) - (pb === -1 ? PRIMEIROS.length : pb);
                return this._comparar(nome(a), nome(b));
            });
            if (ordenado.join() !== atual.join())
                config.set_strv('apps', ordenado);
        }
    }
}
