// Doors OS 0.5: a etiqueta do computador (org.doors.infomaquina) ganhou mais valores
// (usuário, número de série...). O widget que já estava na área de trabalho tinha o
// tamanho de 3 linhas: este script põe ele de novo no canto de cima à direita, maior.
// O Plasma roda este script uma vez por usuário.
var largura = gridUnit * 22
var altura = gridUnit * 10
var areas = desktops()
for (var i = 0; i < areas.length; i++) {
    var area = areas[i]
    var antigos = area.widgets("org.doors.infomaquina")
    if (antigos.length === 0) {
        continue
    }
    for (var j = 0; j < antigos.length; j++) {
        antigos[j].remove()
    }
    var tela = screenGeometry(area.screen)
    area.addWidget("org.doors.infomaquina",
                   Math.max(0, tela.width - largura - gridUnit), gridUnit,
                   largura, altura)
}
