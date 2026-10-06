# YouTube Playlist Sorter Extension

Una extensión de Chrome para ordenar visualmente los vídeos de cualquier playlist de YouTube por duración.

## Características

- **Ordenar por Duración**: Ascendente, Descendente o Aleatorio.
- **Filtros Inteligentes**: Oculta vídeos que superen X minutos (ej: "Ver solo vídeos de < 5 minutos").
- **Modo Silencioso**: El panel desaparece automáticamente cuando se aplica tu orden guardado. Pasa el ratón por la esquina inferior derecha para verlo de nuevo.
- **Persistencia**: Recuerda tu orden y filtros para cada playlist individualmente.
- **Privacidad**: Todo funciona localmente. No se envían datos a ningún servidor.

## Instalación

1. Descarga o clona este repositorio.
2. Abre Chrome y ve a `chrome://extensions/`.
3. Activa el "Modo de desarrollador" en la esquina superior derecha.
4. Haz clic en "Cargar descomprimida" y selecciona la carpeta del proyecto.

## Uso

1. Navega a cualquier playlist o cola de reproducción de YouTube.
2. Usa el panel flotante para ordenar o filtrar.
3. **Reset**: Para volver al estado original, pulsa "Reset".

## Estructura de Archivos

- `manifest.json`: Configuración v3 (Permisos mínimos).
- `content.js`: Motor lógico (MutationObservers, Sort, Storage).
- `styles.css`: Estilos modernos (Variables CSS, Modo Oscuro, Responsive).
- `icons/`: Iconos de la aplicación (16, 48, 128px).
- `PRIVACY_POLICY.md`: Política de privacidad y transparencia.
