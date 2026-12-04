# ARClothes

Probador virtual de cuerpo completo en HTML, CSS y JavaScript. Incluye seis variantes de color de camisetas, pantalones y zapatos.

## Probar en local

Desde la raíz del repositorio, ejecuta `python3 -m http.server 3000` y abre `http://localhost:3000`. El navegador permite la cámara en localhost y en sitios HTTPS. Vercel sirve directamente los archivos estáticos desde la raíz.

- El modo demo aplica las prendas sobre una fotografía y conserva las sombras y los pliegues de la tela.
- Para el modo en vivo, activa la cámara, pulsa **Calibrar fondo** y sal del encuadre durante la cuenta regresiva. Vuelve de frente, de pies a cabeza, con los brazos y pies un poco separados. Recalibra si mueves la cámara o cambia la luz.
- La cámara solo requiere permiso de video. El reconocimiento y la composición ocurren en el navegador, sin modelos de IA, cuentas ni llamadas a APIs de procesamiento.
- La detección compara los fotogramas con el fondo vacío para extraer la silueta y estimar hombros, cintura y piernas. Las mallas 2D se ajustan a esas proporciones. Funciona con una persona de frente, un fondo quieto y ropa que contraste con el fondo. Los giros amplios, las oclusiones y los cambios grandes de silueta quedan fuera del ajuste de esta versión.

## Créditos

- Demostración y texturas adaptadas de [MART PRODUCTION, vía Pexels](https://www.pexels.com/photo/a-man-wearing-a-plain-white-shirt-and-denim-pants-8217535/), bajo la [licencia de Pexels](https://www.pexels.com/license/).
- DM Sans y Manrope se sirven localmente. Sus licencias SIL Open Font License están en `assets/vendor/`.
