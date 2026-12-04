# YouTube Playlist Sorter

Una extensión moderna, ligera y minimalista para Google Chrome que se integra de forma 100% nativa con YouTube para ordenar, filtrar y explorar cualquier lista de reproducción o cola de reproducción por duración, título alfabético o palabras clave.

![Chrome Extension](https://img.shields.io/badge/Manifest-V3-red?style=flat-square)
![Version](https://img.shields.io/badge/Version-2.2.2-blue?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

---

## ✨ Características Principales

- **⚡ Carga Automática Inteligente (con opción de parada)**:
  - Descarga automáticamente los vídeos de la playlist al entrar para poder ordenarlos todos desde el primer segundo.
  - Incluye el botón **`⬇ Cargar todo`** (que se transforma en **`⏹ Parar (N)`** durante la carga para detenerla cuando quieras) y el interruptor persistente **`Carga automática al entrar`**.
  - Funciona tanto en páginas de playlist (`/playlist?list=...`) como en la cola lateral mientras ves un vídeo (`/watch?v=...&list=...`).

- **▲▼ Ordenación por Duración**:
  - **Corto primero (▲)**: De menor a mayor duración (incluye Shorts y vídeos largos).
  - **Largo primero (▼)**: De mayor a menor duración.
  - **Mix (⟳)**: Mezcla aleatoria instantánea.

- **🔤 Ordenación Alfabética por Título**:
  - Alterna entre **A → Z** y **Z → A** con ordenación alfanumérica natural (`Episodio 2` antes de `Episodio 10`).

- **⇄ Invertir Orden**:
  - Invierte el orden visible actual con un solo clic.

- **🔍 Búsqueda en Tiempo Real (sin distinción de tildes)**:
  - Filtra al instante mientras escribes; buscar `musica` también encuentra `Música`.
  - Si ningún vídeo coincide, oculta todos los elementos y muestra un aviso limpio de _"No se encontraron vídeos"_.
  - Botón `✕` o tecla `Escape` para limpiar rápidamente.

- **⏱️ Filtro por Duración Máxima (`hh:mm:ss`)**:
  - Campo pre-rellenado con `00:00:00` para editar horas, minutos o segundos fácilmente.
  - Admite formatos como `01:30:00`, `15:00`, `5:30`, `10m` o números simples (`15` = 15 minutos).

- **↶ Deshacer y ↺ Restablecer**:
  - **Deshacer (`↶`)**: Revierte hasta las últimas 10 acciones de orden o filtro sin recargar la página.
  - **Restablecer (`↺`)**: Devuelve al instante la playlist a su orden original y limpia todos los filtros.

- **🎨 Diseño Nativo de YouTube & Auto-Sync**:
  - Sincronización automática con el modo **Oscuro / Claro** de YouTube (con botón manual `☀` / `🌙`).
  - Panel flotante arrastrable y minimizable (`Alt + S`) a un botón circular con contador de vídeos.

- **🛡️ Cero Loops & 100% Compatible con Trusted Types**:
  - Reordena mediante CSS (`order`) sobre el contenedor exacto de la lista sin destruir el DOM ni provocar recargas infinitas de YouTube.

---

## 🚀 Cómo Instalar en Chrome (en 1 minuto)

### Opción A: Descarga directa (sin usar Git)
1. Haz clic en el botón verde **Code → Download ZIP** en este repositorio y descomprime la carpeta en tu ordenador.
2. Abre Google Chrome y entra en:
   ```text
   chrome://extensions/
   ```
3. Activa el **Modo de desarrollador** (esquina superior derecha).
4. Haz clic en **Cargar descomprimida** y selecciona la carpeta del proyecto (`ExtensionYoutube`).
5. ¡Listo! Entra en cualquier playlist de YouTube y verás el panel flotante **Playlist Sorter**.

### Opción B: Con Git
```bash
git clone https://github.com/Raul-data/ExtensionYoutube.git
```
Después sigue los pasos **2 al 5** anteriores seleccionando la carpeta clonada.

---

## ⌨️ Atajos y Controles Rápidos

| Acción | Atajo / Método |
| :--- | :--- |
| **Minimizar / Expandir panel** | `Alt + S` o botón `−` / `⇅` |
| **Mover panel flotante** | Arrastrar desde la cabecera (_Playlist Sorter_) |
| **Aplicar filtro de tiempo** | `Enter` dentro del campo `Máx` o botón `✓` |
| **Limpiar filtro o búsqueda** | Tecla `Escape` o botón `✕` |
| **Detener carga automática** | Pulsar `⏹ Parar` en el botón de carga |
| **Cambiar tema manual** | Botón `☀` / `🌙` en la cabecera |

---

## 📁 Estructura del Proyecto

```text
├── manifest.json         # Manifiesto V3 de Chrome (permisos mínimos de storage)
├── content.js            # Lógica principal: ordenación, filtros, auto-load y UI
├── styles.css            # Estilos nativos de YouTube (tema claro/oscuro y animaciones)
├── icons/                # Iconos de la extensión (16px, 48px, 128px)
├── PRIVACY_POLICY.md     # Política de privacidad (Inglés)
├── PRIVACY_POLICY_ES.md  # Política de privacidad (Español)
├── LICENSE               # Licencia MIT
├── .gitignore            # Exclusiones de archivos locales y privados
└── README.md             # Documentación del proyecto
```

---

## 🔒 Privacidad y Seguridad

- **100% Local**: No envía datos a servidores externos ni incluye analíticas o rastreo.
- **Permisos Mínimos**: Solo usa `storage` en Chrome para recordar tu orden, filtros y posición del panel por playlist.
- **Sin `innerHTML`**: Construcción segura de nodos DOM compatible con las políticas `TrustedHTML` de YouTube.

---

## 📄 Licencia

Distribuido bajo la Licencia MIT. Consulta el archivo [LICENSE](LICENSE) para más detalles. Si encuentras algún error o quieres proponer una mejora, puedes abrir un [Issue en GitHub](https://github.com/Raul-data/ExtensionYoutube/issues).
