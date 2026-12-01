//! Sons das teclas, do erro e dos acertos, e música de fundo.
//!
//! Toca pelo GtkMediaFile (GStreamer, pacote libgtk-4-media-gstreamer). Se o
//! backend de mídia ou os arquivos faltarem, o programa segue em silêncio.
//! Os arquivos ficam em /usr/share/doors-digitacao/sons (gerados por
//! sons/gerar-sons.py, domínio público).

use gtk::prelude::*;
use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Efeito {
    /// tecla certa (letras, números, pontuação)
    Tecla,
    /// barra de espaço
    Espaco,
    /// tecla errada
    Erro,
    /// palavra completa no jogo
    Palavra,
    /// perdeu uma vida no jogo
    Vida,
    /// lição ou teste concluído
    Conclusao,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Musica {
    /// lições, testes e o resto do programa
    Calma,
    /// durante o jogo
    Jogo,
}

/// Algumas cópias de cada som, usadas em rodízio: assim uma tecla não corta a anterior.
struct Grupo {
    arquivos: Vec<gtk::MediaFile>,
    proximo: Cell<usize>,
}

impl Grupo {
    fn novo(pasta: &Path, nomes: &[&str], copias: usize, volume: f64) -> Grupo {
        let mut arquivos = Vec::new();
        for _ in 0..copias {
            for nome in nomes {
                let m = gtk::MediaFile::for_filename(pasta.join(format!("{nome}.ogg")));
                m.set_volume(volume);
                arquivos.push(m);
            }
        }
        Grupo { arquivos, proximo: Cell::new(0) }
    }

    fn tocar(&self) {
        if self.arquivos.is_empty() {
            return;
        }
        let i = self.proximo.get() % self.arquivos.len();
        self.proximo.set(i + 1);
        let m = &self.arquivos[i];
        if m.error().is_some() {
            return;
        }
        // recomeça do início, mesmo que ainda esteja tocando ou já tenha terminado
        if m.is_playing() {
            m.pause();
        }
        if m.is_seekable() {
            m.seek(0);
        }
        m.play();
    }
}

pub struct Sons {
    pasta: Option<PathBuf>,
    grupos: RefCell<Vec<(Efeito, Grupo)>>,
    musicas: RefCell<Vec<(Musica, gtk::MediaFile)>>,
    efeitos_ligados: Cell<bool>,
    musica_ligada: Cell<bool>,
    /// música que deveria estar tocando agora
    atual: Cell<Musica>,
    /// a janela está em primeiro plano (sem foco, a música pausa)
    ativo: Cell<bool>,
}

/// Onde estão os .ogg: variável DOORS_DIGITACAO_SONS, pasta instalada ou data/sons ao lado do código.
fn achar_pasta() -> Option<PathBuf> {
    let mut candidatas: Vec<PathBuf> = Vec::new();
    if let Some(p) = std::env::var_os("DOORS_DIGITACAO_SONS") {
        candidatas.push(PathBuf::from(p));
    }
    candidatas.push(PathBuf::from("/usr/share/doors-digitacao/sons"));
    if let Ok(exe) = std::env::current_exe() {
        // desenvolvimento: target/release/doors-digitacao -> ../../data/sons
        if let Some(raiz) = exe.parent().and_then(|p| p.parent()).and_then(|p| p.parent()) {
            candidatas.push(raiz.join("data").join("sons"));
        }
    }
    candidatas.into_iter().find(|p| p.join("tecla1.ogg").is_file())
}

impl Sons {
    pub fn novo(efeitos_ligados: bool, musica_ligada: bool) -> Sons {
        let s = Sons {
            pasta: achar_pasta(),
            grupos: RefCell::new(Vec::new()),
            musicas: RefCell::new(Vec::new()),
            efeitos_ligados: Cell::new(efeitos_ligados),
            musica_ligada: Cell::new(musica_ligada),
            atual: Cell::new(Musica::Calma),
            ativo: Cell::new(true),
        };
        if efeitos_ligados {
            s.preparar_efeitos();
        }
        s
    }

    /// Abre os arquivos dos efeitos (antes da primeira tecla, para não atrasar o som).
    fn preparar_efeitos(&self) {
        let Some(pasta) = self.pasta.as_deref() else { return };
        if !self.grupos.borrow().is_empty() {
            return;
        }
        *self.grupos.borrow_mut() = vec![
            (Efeito::Tecla, Grupo::novo(pasta, &["tecla1", "tecla2", "tecla3"], 1, 0.55)),
            (Efeito::Espaco, Grupo::novo(pasta, &["espaco"], 1, 0.55)),
            (Efeito::Erro, Grupo::novo(pasta, &["erro"], 1, 0.6)),
            (Efeito::Palavra, Grupo::novo(pasta, &["palavra"], 1, 0.5)),
            (Efeito::Vida, Grupo::novo(pasta, &["vida"], 1, 0.6)),
            (Efeito::Conclusao, Grupo::novo(pasta, &["conclusao"], 1, 0.6)),
        ];
    }

    pub fn efeitos_ligados(&self) -> bool {
        self.efeitos_ligados.get()
    }

    pub fn musica_ligada(&self) -> bool {
        self.musica_ligada.get()
    }

    pub fn ligar_efeitos(&self, sim: bool) {
        self.efeitos_ligados.set(sim);
        if sim {
            self.preparar_efeitos();
        }
    }

    pub fn ligar_musica(&self, sim: bool) {
        self.musica_ligada.set(sim);
        self.aplicar_musica();
    }

    pub fn tocar(&self, e: Efeito) {
        if !self.efeitos_ligados.get() {
            return;
        }
        if let Some((_, g)) = self.grupos.borrow().iter().find(|(k, _)| *k == e) {
            g.tocar();
        }
    }

    /// Som de uma tecla digitada: espaço tem som próprio.
    pub fn tecla(&self, c: char, certo: bool) {
        self.tocar(match (certo, c) {
            (false, _) => Efeito::Erro,
            (true, ' ') => Efeito::Espaco,
            _ => Efeito::Tecla,
        });
    }

    /// Escolhe a música de fundo (troca na hora, se a música estiver ligada).
    pub fn musica(&self, m: Musica) {
        if self.atual.get() != m {
            self.atual.set(m);
            self.aplicar_musica();
        }
    }

    /// Janela ganhou ou perdeu o foco.
    pub fn janela_ativa(&self, sim: bool) {
        self.ativo.set(sim);
        self.aplicar_musica();
    }

    fn arquivo_musica(&self, m: Musica) -> Option<gtk::MediaFile> {
        if let Some((_, f)) = self.musicas.borrow().iter().find(|(k, _)| *k == m) {
            return Some(f.clone());
        }
        let pasta = self.pasta.as_deref()?;
        let nome = match m {
            Musica::Calma => "musica-calma.ogg",
            Musica::Jogo => "musica-jogo.ogg",
        };
        let f = gtk::MediaFile::for_filename(pasta.join(nome));
        f.set_loop(true);
        f.set_volume(match m {
            Musica::Calma => 0.35,
            Musica::Jogo => 0.45,
        });
        self.musicas.borrow_mut().push((m, f.clone()));
        Some(f)
    }

    /// Toca só a música atual (se ligada e com a janela em foco) e pausa as outras.
    fn aplicar_musica(&self) {
        let tocar = self.musica_ligada.get() && self.ativo.get();
        let atual = self.atual.get();
        for (m, f) in self.musicas.borrow().iter() {
            if *m != atual || !tocar {
                f.pause();
            }
        }
        if tocar {
            if let Some(f) = self.arquivo_musica(atual) {
                if f.error().is_none() {
                    // set_playing espera o arquivo ficar pronto (play() sozinho seria ignorado)
                    f.set_playing(true);
                }
            }
        }
    }
}
