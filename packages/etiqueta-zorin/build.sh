#!/bin/sh
# Monta o pacote doors-etiqueta (etiqueta do computador para Zorin OS / Ubuntu).
# O script da etiqueta e o conky vêm do pacote do Doors (packages/doors-os/info-maquina),
# para os dois ficarem sempre iguais.
#   sh packages/etiqueta-zorin/build.sh [pasta-de-saída]
set -e
AQUI=$(cd "$(dirname "$0")" && pwd)
DOORS=$AQUI/../doors-os
VERSAO=1.0.0
SAIDA=${1:-$AQUI/saida}
R=$(mktemp -d)
trap 'rm -rf "$R"' EXIT
chmod 755 "$R"

install -d "$R/DEBIAN" "$R/usr/bin" "$R/usr/lib/doors-etiqueta" "$R/etc/doors" \
  "$R/etc/xdg/autostart" "$R/usr/share/doors/info-maquina" "$R/usr/share/applications" \
  "$R/lib/systemd/system" "$R/usr/share/doc/doors-etiqueta"

sed "s/@VERSAO@/$VERSAO/" "$AQUI/DEBIAN/control" > "$R/DEBIAN/control"
install -m 644 "$AQUI/DEBIAN/conffiles" "$AQUI/DEBIAN/triggers" "$R/DEBIAN/"
install -m 755 "$AQUI/DEBIAN/postinst" "$AQUI/DEBIAN/prerm" "$AQUI/DEBIAN/postrm" "$R/DEBIAN/"

install -m 755 "$DOORS/info-maquina/doors-info-maquina" "$AQUI/doors-patrimonio" "$R/usr/bin/"
install -m 644 "$DOORS/info-maquina/info-maquina.conf" "$R/etc/doors/"
install -m 644 "$DOORS/info-maquina/conky.conf" "$R/usr/share/doors/info-maquina/"
# conky só no Zorin Lite (XFCE); no GNOME quem mostra é a extensão
sed 's/^OnlyShowIn=.*/OnlyShowIn=XFCE;/' "$DOORS/info-maquina/doors-info-maquina.desktop" \
  > "$R/etc/xdg/autostart/doors-info-maquina.desktop"
install -m 644 "$AQUI/doors-etiqueta-ligar.desktop" "$R/etc/xdg/autostart/"
install -m 644 "$AQUI/doors-patrimonio.desktop" "$R/usr/share/applications/"
install -m 644 "$DOORS/debian/doors-artwork.doors-info-maquina-serie.service" \
  "$R/lib/systemd/system/doors-info-maquina-serie.service"
install -m 755 "$AQUI/ligar-extensao" "$R/usr/lib/doors-etiqueta/"
for p in gnome-42 gnome-45; do
  install -d "$R/usr/lib/doors-etiqueta/$p"
  install -m 644 "$AQUI/$p/"* "$R/usr/lib/doors-etiqueta/$p/"
done
# "Patrimônio" na configuração: no Zorin quem pergunta é o doors-patrimonio
sed -i 's/(perguntado pelo assistente Entrar no domínio)/(trocado em "Patrimônio do computador" no menu, ou com doors-patrimonio)/' \
  "$R/etc/doors/info-maquina.conf"
printf 'Etiqueta do computador (Doors OS) para Zorin OS e Ubuntu.\nhttps://github.com/1tbps/doors-os\n' \
  > "$R/usr/share/doc/doors-etiqueta/README"

mkdir -p "$SAIDA"
dpkg-deb --root-owner-group -Zxz --build "$R" "$SAIDA/doors-etiqueta_${VERSAO}_all.deb"
