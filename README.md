# YouTube Playlist Sorter 2026

Una extensión moderna, ligera y minimalista para Google Chrome que se integra de forma 100% nativa con la interfaz de YouTube para ordenar, filtrar y organizar cualquier lista de reproducción o cola de vídeos por duración, título alfabético o palabras clave.

![Chrome Extension](https://img.shields.io/badge/Manifest-V3-red?style=flat-square)
![Version](https://img.shields.io/badge/Version-2.2.1-blue?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

---

## ✨ Características Principales

- **⚡ Carga Automática al Entrar (Auto-Load Inteligente)**:
  - Descarga automáticamente la playlist completa nada más entrar para que no tengas que pulsar nada.
  - Incluye un interruptor **`[✓] Carga automática al entrar`** con memoria persistente para desactivarlo o activarlo en cualquier momento.
  - Límite de seguridad para no sobrecargar el navegador en listas infinitas.

- **▲▼ Ordenación por Duración**:
  - **Corto primero (▲)**: De menor a mayor duración (segundos a horas).
  - **Largo primero (▼)**: De mayor a menor duración.
  - **Mix (⟳)**: Orden aleatorio instantáneo.

- **🔤 Ordenación Alfabética por Título**:
  - Alterna entre **A → Z** y **Z → A**.
  - Ordenación alfanumérica natural (`Episodio 2` antes de `Episodio 10`), respetando acentos, caracteres especiales y mayúsculas.

- **⇄ Invertir Orden**:
  - Voltea de inmediato la lista visible sin necesidad de reordenar o consultar de nuevo.

- **🔍 Búsqueda en Tiempo Real & Ocultación Estricta (0 Resultados)**:
  - Filtra instantáneamente los vídeos en tiempo real mientras escribes.
  - **Ocultación infalible**: Oculta con prioridad `!important` y clase dedicada todo vídeo que no coincida. Si buscas una palabra como `css` y ningún vídeo coincide, se ocultan absolutamente todos y se muestra una tarjeta limpia de _"No se encontraron vídeos"_.
  - Compatible con los nuevos componentes de YouTube (`yt-lockup-view-model` y Web Components).
  - Botón `✕` para limpiar la búsqueda rápidamente o con tecla `Escape`.

- **⏱️ Filtro por Duración Máxima Flexible (`hh:mm:ss`)**:
  - Viene pre-rellenado con `00:00:00` para editar horas, minutos o segundos con un clic.
  - Admite formatos `1:30:00` (1h 30m), `45:00` (45 min), `5:30` (5 min 30s) o números simples (`15` = 15 min).

- **↶ Deshacer / Undo Inmediato**:
  - Pila de historial que permite revertir hasta 10 acciones previas (órdenes o filtros) sin recargar la página.

- **🎨 Diseño 100% Nativo de YouTube & Auto-Sync**:
  - Tipografía `Roboto` y paleta oficial de YouTube (`#282828`, `#3ea6ff`, etc.).
  - Sincronización automática con el modo Oscuro / Claro de YouTube.
  - Botón colapsado circular (`Alt+S`) con **badge de conteo de vídeos**.

- **🛡️ Cero Loops & Cero Spinners**:
  - Arquitectura puramente CSS (`style.order` + `!important`) que no destruye el DOM de YouTube ni activa recargas continuas de Polymer.

---

## 🚀 Instalación en Chrome

1. Descarga o clona este repositorio en tu ordenador:
   ```bash
   git clone https://github.com/tu-usuario/youtube-playlist-sorter.git
   ```
2. Abre Google Chrome y escribe en la barra de direcciones:
   ```text
   chrome://extensions/
   ```
3. Activa la casilla **Modo de desarrollador** (en la esquina superior derecha).
4. Haz clic en el botón **Cargar descomprimida**.
5. Selecciona la carpeta del proyecto (`ExtensionYoutube`).
6. ¡Listo! Al entrar en cualquier playlist de YouTube verás el panel flotante integrado.

---

## ⌨️ Atajos de Teclado y Gestos

| Acción                         | Atajo / Método                                  |
| ------------------------------ | ----------------------------------------------- |
| **Minimizar / Expandir panel** | `Alt + S` o botón `−` / `⇅`                     |
| **Mover panel flotante**       | Arrastrar desde la cabecera (_Playlist Sorter_) |
| **Aplicar filtro de tiempo**   | `Enter` dentro del campo de tiempo              |
| **Limpiar búsqueda de texto**  | Tecla `Escape` o botón `✕`                      |
| **Cambiar tema manual**        | Botón `☀` / `🌙` en la cabecera                 |

---

## 📁 Estructura del Proyecto

```text
├── manifest.json       # Manifiesto V3 de Chrome (permisos mínimos de storage)
├── content.js          # Motor lógico: ordenación, filtros, listeners SPA y renderizado UI
├── styles.css          # Estilos nativos de YouTube (modo oscuro/claro, snackbars y animaciones)
├── icons/              # Iconografía oficial (16px, 48px, 128px)
├── .gitignore          # Exclusiones seguras para control de versiones en GitHub
├── README.md           # Documentación general y guía de uso
└── simulation/         # Entorno local para pruebas y mock de playlists
```

---

## 🔒 Privacidad y Permisos

- **100% Local**: No se envía ningún dato a servidores externos ni a telemetría.
- **Permisos Mínimos**: Únicamente utiliza `storage` para recordar tu orden favorito o la posición del panel en pantalla para cada playlist individualmente.
- Compatible con **Trusted Types** de YouTube (sin llamadas a `innerHTML`).

---

## 📄 Licencia

Distribuido bajo la Licencia MIT. Consulta el archivo `LICENSE` o `PRIVACY_POLICY.md` para más información.
